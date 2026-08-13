/**
 * Normalization of `judge/rubric_panel_judge.json` into a {@link JudgeReport}.
 *
 * The panel's on-disk shape drifts between archives in ways that are easy to
 * "simplify" into bugs, so the counter-intuitive rules are commented at the point
 * where they are enforced. The three that matter most:
 *
 *   - the axis SET is not fixed, and two judges in the SAME file can rate different
 *     axes (verified: one archive has 4 axes from one judge and 9 from the other);
 *   - one axis was RENAMED across archive generations (`oracle_robustness` →
 *     `oracle_reproducibility`), so keys must be canonicalized before anything is
 *     compared or merged;
 *   - `ratings.final` is neither the union of the axes nor a plain mean of them.
 *
 * Nothing here throws. A shape we do not recognize degrades to `null` fields rather
 * than failing the whole archive.
 */

import { parseCitations } from '../ui/citations';
import type {
  AxisKey,
  AxisRating,
  AxisSummary,
  Citation,
  JudgeId,
  JudgeReport,
  ReasonTag,
  Verdict,
} from './types';

// ---------------------------------------------------------------------------
// Axis registry
// ---------------------------------------------------------------------------

/**
 * Pre-rename key → canonical key. Canonicalization runs FORWARD, to the newest name,
 * so an old archive and a new one can be compared axis-for-axis. The key as written
 * survives on {@link AxisRating.rawAxis} for provenance.
 */
export const AXIS_ALIASES: Readonly<Record<string, AxisKey>> = {
  oracle_robustness: 'oracle_reproducibility',
};

/**
 * Canonical DISPLAY order — the rubric's own grouping: task quality, then tests, then
 * oracle, then packaging.
 *
 * This registry, not the file, drives ordering. `ratings.final` is a JS object whose
 * key order is insertion order with the re-adjudicated axes appended LAST, so reading
 * order off it would shuffle the report around depending on which axes needed a second
 * round — the same archive would look reordered after a re-run.
 */
export const AXIS_ORDER: readonly AxisKey[] = [
  'realism',
  'clarity',
  'self_containedness',
  'prescriptiveness',
  'test_coverage',
  'test_faithfulness',
  'oracle_spec_faithfulness',
  'oracle_no_gaming',
  'oracle_reproducibility',
  'packaging',
];

export const AXIS_LABELS: Readonly<Record<AxisKey, string>> = {
  realism: 'Realism',
  clarity: 'Clarity',
  self_containedness: 'Self-containedness',
  prescriptiveness: 'Prescriptiveness',
  test_coverage: 'Test coverage',
  test_faithfulness: 'Test faithfulness',
  oracle_spec_faithfulness: 'Oracle spec faithfulness',
  oracle_no_gaming: 'Oracle no-gaming',
  oracle_reproducibility: 'Oracle reproducibility',
  packaging: 'Packaging',
};

/** Apply the rename map. Unknown keys pass through unchanged — never dropped. */
export function canonicalAxis(raw: string): AxisKey {
  const key = raw.trim();
  return AXIS_ALIASES[key] ?? key;
}

/** Registry label, else a humanized slug: `some_new_axis` → `Some new axis`. */
export function axisLabel(axis: AxisKey): string {
  const known = AXIS_LABELS[axis];
  if (known !== undefined) return known;
  const words = axis.replace(/[_-]+/g, ' ').trim();
  if (words.length === 0) return axis;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// ---------------------------------------------------------------------------
// Local narrowing helpers
// ---------------------------------------------------------------------------

type Rec = Record<string, unknown>;

function isRec(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asRec(v: unknown): Rec {
  return isRec(v) ? v : {};
}

function asNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Empty strings are a harness stand-in for "absent" and collapse to `null`. */
function asStr(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

const VERDICTS: readonly string[] = ['ok', 'discuss', 'remove'];

function asVerdict(v: unknown): Verdict | null {
  return typeof v === 'string' && VERDICTS.includes(v) ? (v as Verdict) : null;
}

// ---------------------------------------------------------------------------
// Parse
// ---------------------------------------------------------------------------

/** Returns `null` only when this is not a judge payload at all. */
export function parseJudgeReport(raw: unknown): JudgeReport | null {
  if (!isRec(raw)) return null;
  const ratings = raw.ratings;
  if (!isRec(ratings) || !isRec(ratings.per_judge)) return null;

  const perJudgeRaw = ratings.per_judge;
  const judges: JudgeId[] = Object.keys(perJudgeRaw);

  // judgeId → canonical axis → rating.
  const byJudge = new Map<JudgeId, Map<AxisKey, AxisRating>>();
  const allCitations: Citation[] = [];

  for (const judge of judges) {
    const axes = new Map<AxisKey, AxisRating>();
    for (const [rawAxis, entry] of Object.entries(asRec(perJudgeRaw[judge]))) {
      if (!isRec(entry)) continue;
      const rating = asNum(entry.rating);
      if (rating === null) continue;

      const axis = canonicalAxis(rawAxis);
      if (axes.has(axis)) continue; // first spelling wins if an alias collides

      const justification = asStr(entry.justification) ?? '';
      const citations = parseCitations(justification);
      allCitations.push(...citations);

      axes.set(axis, {
        axis,
        rawAxis,
        rating,
        justification,
        // Only some axes carry a severity (one archive has it on exactly two).
        severity: asStr(entry.severity),
        citations,
      });
    }
    byJudge.set(judge, axes);
  }

  const finalScores = new Map<AxisKey, number>();
  for (const [rawAxis, value] of Object.entries(asRec(ratings.final))) {
    const n = asNum(value);
    if (n !== null) finalScores.set(canonicalAxis(rawAxis), n);
  }

  const adjudications = new Map<AxisKey, readonly number[]>();
  for (const [rawAxis, value] of Object.entries(asRec(ratings.adjudications))) {
    if (!Array.isArray(value)) continue;
    const nums = value.map(asNum).filter((n): n is number => n !== null);
    if (nums.length > 0) adjudications.set(canonicalAxis(rawAxis), nums);
  }

  // The axis universe is DERIVED, never the hardcoded registry: judges disagree about
  // which axes exist, and a newly-introduced axis must render rather than vanish.
  const universe = new Set<AxisKey>();
  for (const axes of byJudge.values()) for (const a of axes.keys()) universe.add(a);
  for (const a of finalScores.keys()) universe.add(a);

  const ordered = orderAxes(universe);
  const summaries = ordered.map((axis) =>
    summarizeAxis(axis, judges, byJudge, finalScores, adjudications),
  );

  // The intersection: axes every judge rated. Verified to coincide exactly with the
  // domain of `ratings.final` in every archive checked.
  const axesRatedByAll = ordered.filter((axis) =>
    judges.every((j) => byJudge.get(j)?.has(axis) === true),
  );

  const error = asStr(raw.error);
  const coverage = { rated: axesRatedByAll.length, total: universe.size };
  const ts = asNum(raw.timestamp);

  const reviewedFiles = Array.from(
    new Set(allCitations.map((c) => c.file)),
  ).sort((a, b) => a.localeCompare(b));

  return {
    taskName: asStr(raw.task_name),
    verdict: asVerdict(raw.verdict),
    reasonTag: (asStr(raw.reason_tag) as ReasonTag | null) ?? null,
    passed: typeof raw.rubric_panel_judge === 'boolean' ? raw.rubric_panel_judge : null,
    profile: asStr(raw.profile),
    error,
    // Epoch SECONDS as a float — seconds, not milliseconds.
    timestamp: ts === null ? null : new Date(ts * 1000),
    formattedReport: asStr(raw.formatted_report),
    judges,
    axes: summaries,
    axesRatedByAll,
    coverage,
    // A 429 in `error` coexists with `verdict: 'ok'` in real archives. That makes the
    // run DEGRADED (its scores are not comparable to a complete panel's) but it does
    // NOT invalidate the verdict, which is reported verbatim either way.
    degraded: error !== null || coverage.rated < coverage.total,
    reviewedFiles,
  };
}

/** Registry order first; anything unrecognized appended alphabetically. */
function orderAxes(universe: ReadonlySet<AxisKey>): AxisKey[] {
  const known = AXIS_ORDER.filter((a) => universe.has(a));
  const extra = Array.from(universe)
    .filter((a) => !AXIS_ORDER.includes(a))
    .sort((a, b) => a.localeCompare(b));
  return [...known, ...extra];
}

function summarizeAxis(
  axis: AxisKey,
  judges: readonly JudgeId[],
  byJudge: ReadonlyMap<JudgeId, ReadonlyMap<AxisKey, AxisRating>>,
  finalScores: ReadonlyMap<AxisKey, number>,
  adjudications: ReadonlyMap<AxisKey, readonly number[]>,
): AxisSummary {
  const perJudge = new Map<JudgeId, AxisRating | null>();
  const values: number[] = [];

  for (const judge of judges) {
    // Every judge gets an entry so the UI can tell "did not rate" from "rated 0".
    const rating = byJudge.get(judge)?.get(axis) ?? null;
    perJudge.set(judge, rating);
    if (rating !== null) values.push(rating.rating);
  }

  const mean =
    values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : null;
  const spread = values.length > 0 ? Math.max(...values) - Math.min(...values) : null;

  // `ratings.final` covers only the INTERSECTION of the judges' axes. An axis rated by
  // one judge alone is absent from it, and its final is `null` — do not "repair" this
  // by substituting the mean, which would silently promote a single opinion into a
  // panel result.
  const final = finalScores.get(axis) ?? null;

  // Where an axis was re-adjudicated, the adjudicated pair drives `final` and the raw
  // per-judge mean no longer explains it (observed: per-judge [5, 1] → adjudicated
  // [5, 5] → final 5.0, against a mean of 3.0).
  //
  // Presence of the pair means "a second round RAN", not "the values changed" — some
  // pairs come back identical ([5, 3] → [5, 3]). Do not filter those out as no-ops.
  //
  // The pair stays UNATTRIBUTED on purpose: nothing in the file says position
  // corresponds to judge order, so mapping these back onto named judges would be an
  // invented claim about who revised what.
  const adjudicated = adjudications.get(axis) ?? null;

  const finalDivergesFromMean =
    final !== null && mean !== null && Math.abs(final - mean) > 1e-9;

  return {
    axis,
    label: axisLabel(axis),
    perJudge,
    adjudicated,
    final,
    meanOfPerJudge: mean,
    spread,
    // A 4-vs-5 split is ordinary rater variance, not a dispute. Two full points apart
    // is the band where the panel actually disagrees about the axis — and it is the
    // band that adjudication exists to resolve.
    disagreement: spread !== null && spread >= 2,
    finalDivergesFromMean,
  };
}
