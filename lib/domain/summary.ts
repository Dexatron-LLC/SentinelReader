/**
 * `summary.json` normalization.
 *
 * One filename, TWO incompatible schemas, and up to THREE copies per archive:
 *
 *   v1 "difficulty screen" — difficulty, solvable, oracle_check_summary, agents,
 *      tests_results, text_summary, task_metadata.
 *   v2 "review gate"       — a strict SUPERSET of v1: adds blocking_stage, stages,
 *      verdict, reason_tag, rubric_panel_judge, formatted_report, judge_error.
 *
 * The only discriminator is `'blocking_stage' in raw`. Nothing else distinguishes them:
 * a v2 file carries every v1 key too, so key-count or presence heuristics on the v1
 * half give the wrong answer.
 *
 * Browser-only — no Node imports. Callers supply already-parsed JSON.
 */

import { NESTED_SCREEN_SUMMARY_PATH, SCREEN_SUMMARY_PATH, SUMMARY_PATH } from './family';
import type {
  AgentAggregate,
  AgentSlug,
  GateSummary,
  InvalidReason,
  ReasonTag,
  ScreenSummary,
  StageName,
  StageStatus,
  TaskMetadata,
  TestOutcome,
  TestResultRow,
  Verdict,
} from './types';

// ---------------------------------------------------------------------------
// Narrowing helpers
// ---------------------------------------------------------------------------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** `''` -> `null`, non-string -> `null`. The harness writes `""` for "never set". */
export function strOrNull(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null;
}

/** `{}` -> `null`. The harness writes an empty object for "this section never ran". */
export function presentOrNull<T extends object>(v: T | null | undefined): T | null {
  if (v === null || v === undefined) return null;
  return Object.keys(v).length > 0 ? v : null;
}

/** Non-numbers (and NaN) collapse to 0 rather than poisoning arithmetic downstream. */
function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/** Tri-state: only real booleans survive; anything else is "unknown", not `false`. */
function boolOrNull(v: unknown): boolean | null {
  return typeof v === 'boolean' ? v : null;
}

/** The v2 discriminator. See the module header — this is the ONLY reliable one. */
export function isGateSummary(raw: unknown): boolean {
  return isRecord(raw) && 'blocking_stage' in raw;
}

// ---------------------------------------------------------------------------
// Locating the copies
// ---------------------------------------------------------------------------

export interface SummaryLocations {
  /** The v2 summary, if any. Only the root file is ever a gate summary. */
  gatePath: string | null;
  /** The PREFERRED v1 payload location. */
  screenPath: string | null;
  /** Every `summary.json` found, for diagnostics. */
  candidates: readonly string[];
}

/**
 * Find the summaries in an entry-name list.
 *
 * Preference for the v1 payload runs outermost-dedicated-file first:
 * `difficulty_screen/summary.json`, then `difficulty_screen/logs/summary.json` (and the
 * trial root's own copy when the archive nests differently), then the root file — whose
 * v1 half may or may not be populated. We only ORDER; the caller reads the bytes and
 * decides whether the payload is usable, because emptiness is only visible after
 * parsing.
 */
export function locateSummaries(
  names: readonly string[],
  trialRoot: string,
): SummaryLocations {
  const candidates = names.filter(
    (n) => n === SUMMARY_PATH || n.endsWith(`/${SUMMARY_PATH}`),
  );
  const found = new Set(candidates);

  // The nested copy is normally `difficulty_screen/logs/summary.json`, but derive the
  // trial root's copy too so an archive that nests at a different depth still resolves.
  const preference = [
    SCREEN_SUMMARY_PATH,
    NESTED_SCREEN_SUMMARY_PATH,
    trialRoot === '' ? null : `${trialRoot}${SUMMARY_PATH}`,
    SUMMARY_PATH,
  ];

  let screenPath: string | null = null;
  for (const path of preference) {
    if (path !== null && found.has(path)) {
      screenPath = path;
      break;
    }
  }

  return {
    gatePath: found.has(SUMMARY_PATH) ? SUMMARY_PATH : null,
    screenPath,
    candidates,
  };
}

// ---------------------------------------------------------------------------
// v1 — difficulty screen
// ---------------------------------------------------------------------------

/** `oracle` and `nop` are reference arms (upper/lower bound), not agents under test. */
const REFERENCE_ARMS: ReadonlySet<string> = new Set(['oracle', 'nop']);

function parseInvalidReasons(raw: unknown): readonly InvalidReason[] {
  if (!isRecord(raw)) return [];
  return Object.entries(raw)
    .map(([reason, count]) => ({ reason, count: num(count) }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
}

function parseAgents(raw: Record<string, unknown>): readonly AgentAggregate[] {
  const out: AgentAggregate[] = [];

  for (const [slug, value] of Object.entries(raw)) {
    const a = isRecord(value) ? value : {};
    out.push({
      slug: slug as AgentSlug,
      // accuracy stays a genuine number (0 default) — it is a ratio, not a count.
      accuracy: num(a.accuracy),
      nRuns: num(a.n_runs),
      nSuccesses: num(a.n_successes),
      nAgentTimeouts: num(a.n_agent_timeouts),
      nOtherFailures: num(a.n_other_failures),
      nInvalid: num(a.n_invalid),
      nValid: num(a.n_valid),
      invalidReasons: parseInvalidReasons(a.invalid_reasons),
      isReferenceArm: REFERENCE_ARMS.has(slug),
    });
  }

  // Reference arms sort LAST: they are context for the agents under test, not results.
  return out.sort(
    (a, b) =>
      Number(a.isReferenceArm) - Number(b.isReferenceArm) || a.slug.localeCompare(b.slug),
  );
}

function parseOutcomes(raw: unknown): readonly TestOutcome[] {
  if (!Array.isArray(raw)) return [];
  // Anything that is not literally 'passed' counts as a failure: an unrecognized
  // outcome string must not be silently read as a pass.
  return raw.map((o): TestOutcome => (o === 'passed' ? 'passed' : 'failed'));
}

function parseTests(raw: unknown): readonly TestResultRow[] {
  if (!isRecord(raw)) return [];

  const rows: TestResultRow[] = Object.entries(raw).map(([testId, value]) => {
    const outcomes = parseOutcomes(value);
    const passed = outcomes.filter((o) => o === 'passed').length;
    return {
      testId,
      outcomes,
      passRate: outcomes.length === 0 ? 0 : passed / outcomes.length,
      flaky: passed > 0 && passed < outcomes.length,
      // A row with no runs is "no data", not "never passed" — don't cry wolf.
      neverPassed: outcomes.length > 0 && passed === 0,
    };
  });

  // Failures first: the real corpus has 365 rows with 4 failures, and a UI that sorts
  // alphabetically buries exactly the rows anyone opened the file to find.
  return rows.sort((a, b) => {
    const rank = (r: TestResultRow): number => (r.neverPassed ? 0 : r.flaky ? 1 : 2);
    return rank(a) - rank(b) || a.testId.localeCompare(b.testId);
  });
}

function parseTaskMetadata(raw: unknown): TaskMetadata | null {
  if (!isRecord(raw)) return null;
  // `{}` means the screen never populated it — distinct from "populated with blanks".
  const present = presentOrNull(raw);
  if (present === null) return null;

  return {
    category: strOrNull(present.category),
    subcategories: Array.isArray(present.subcategories)
      ? present.subcategories.filter((s): s is string => typeof s === 'string')
      : [],
    languages: Array.isArray(present.languages)
      ? present.languages.filter((s): s is string => typeof s === 'string')
      : [],
    codebaseSize: strOrNull(present.codebase_size),
    numberOfMilestones:
      typeof present.number_of_milestones === 'number'
        ? present.number_of_milestones
        : null,
  };
}

/**
 * Parse the v1 payload out of any summary — including the v1 half of a v2 file.
 *
 * Returns `null` when the screen did not run. The ONLY sound signal for that is an
 * empty/missing `agents` map:
 *
 *   - `difficulty` is `""` in EVERY v2 summary, including archives where the screen ran
 *     to completion with 4 agents and 365 test rows. Empty difficulty means NOTHING.
 *   - "v2 implies the v1 half is empty" is likewise FALSE — observed populated.
 */
export function parseScreenSummary(raw: unknown, sourcePath: string): ScreenSummary | null {
  if (!isRecord(raw)) return null;

  const agentsRaw = isRecord(raw.agents) ? presentOrNull(raw.agents) : null;
  if (agentsRaw === null) return null;

  return {
    difficulty: strOrNull(raw.difficulty),
    solvable: raw.solvable === true,
    oracleCheckSummary: strOrNull(raw.oracle_check_summary),
    agents: parseAgents(agentsRaw),
    tests: parseTests(raw.tests_results),
    textSummary: strOrNull(raw.text_summary),
    taskMetadata: parseTaskMetadata(raw.task_metadata),
    sourcePath,
  };
}

// ---------------------------------------------------------------------------
// v2 — review gate
// ---------------------------------------------------------------------------

/** Rendering order. Unknown stage names are appended so a new stage shows up. */
const CANONICAL_STAGES: readonly string[] = ['judge', 'difficulty_screen'];

const VERDICTS: ReadonlySet<string> = new Set<Verdict>(['ok', 'discuss', 'remove']);

function parseStage(name: string, raw: unknown): StageStatus {
  const s = isRecord(raw) ? raw : {};
  return {
    // Cast: only 'judge' and 'difficulty_screen' have ever appeared, but an unknown
    // stage is carried through for display rather than dropped.
    name: name as StageName,
    ran: s.ran === true,
    // TRI-STATE. `null` = the stage did not run; coercing it to `false` would render a
    // skipped stage as a failed one (observed: difficulty_screen ran:false, null).
    evalPassed: boolOrNull(s.eval_passed),
    runtimeError: s.runtime_error === true,
    displayMessage: strOrNull(s.display_message),
  };
}

function parseStages(raw: unknown): readonly StageStatus[] {
  if (!isRecord(raw)) return [];

  const keys = Object.keys(raw);
  const ordered = [
    ...CANONICAL_STAGES.filter((k) => keys.includes(k)),
    ...keys.filter((k) => !CANONICAL_STAGES.includes(k)),
  ];

  return ordered.map((k) => parseStage(k, raw[k]));
}

function parseVerdict(raw: unknown): Verdict | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  return VERDICTS.has(v) ? (v as Verdict) : null;
}

/**
 * Parse a v2 review-gate summary. Returns `null` for anything that is not v2.
 *
 * Note that `judgeError` and `verdict: 'ok'` legitimately coexist — a 429 from the
 * judge provider alongside a passing panel is real and observed (zips 23, 24, 25, 28,
 * 30). Do not "reconcile" them by nulling one out; both are what happened.
 */
export function parseGateSummary(raw: unknown, sourcePath: string): GateSummary | null {
  if (!isRecord(raw) || !isGateSummary(raw)) return null;

  const report = typeof raw.formatted_report === 'string' ? raw.formatted_report : null;

  return {
    // Cast for the same reason as parseStage: display an unrecognized stage name.
    blockingStage: strOrNull(raw.blocking_stage) as StageName | null,
    stages: parseStages(raw.stages),
    verdict: parseVerdict(raw.verdict),
    reasonTag: strOrNull(raw.reason_tag) as ReasonTag | null,
    rubricPanelJudge: boolOrNull(raw.rubric_panel_judge),
    // Verbatim: this is 80-column pre-wrapped ASCII whose internal spacing IS the
    // layout. Only trailing blank lines are dropped.
    formattedReport: report === null ? null : strOrNull(report.replace(/\n+$/, '')),
    judgeError: strOrNull(raw.judge_error),
    textSummary: strOrNull(raw.text_summary),
    oracleCheckSummary: strOrNull(raw.oracle_check_summary),
    sourcePath,
  };
}
