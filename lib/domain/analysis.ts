/**
 * `analyze-output.json` normalization — the post-hoc LLM review of trials.
 *
 * Present in only a minority of archives (4 of the 26-archive corpus), always at the
 * archive ROOT, shaped:
 *
 *     { results: [ { trial_name, summary, checks: { "<checkId>": {...} }, cost_usd, error } ] }
 *
 * Two shape traps live here, both handled below: the join key is not what its name
 * suggests, and `checks` is an object keyed by check id rather than a list.
 *
 * Browser-only — no Node imports. All I/O goes through the injected {@link ArchiveLike}.
 */

import type { AnalysisCheck, TrialAnalysis, TrialDirId } from './types';
import type { ArchiveLike } from './verifier';
import { isRecord, numOrNull, str, strOrNull } from './verifier';

/** Always at the archive root. No nested variant has been observed. */
export const ANALYSIS_PATH = 'analyze-output.json';

/**
 * `checks` is an OBJECT keyed by check id (`reward_hacking`, `task_specification`), not
 * an array — the id lives in the key, so it is lost if the values are read alone.
 */
function parseChecks(raw: unknown): readonly AnalysisCheck[] {
  if (!isRecord(raw)) return [];

  const out: AnalysisCheck[] = [];
  for (const [id, value] of Object.entries(raw)) {
    const check = isRecord(value) ? value : {};
    const outcome = str(check.outcome).trim().toLowerCase();
    out.push({
      id,
      // Fail-closed: only a literal `pass` is a pass. An unrecognized outcome must not
      // be rendered green — a check we cannot read is a check that did not clear.
      outcome: outcome === 'pass' ? 'pass' : 'fail',
      explanation: str(check.explanation),
    });
  }
  return out;
}

function parseEntry(raw: unknown): TrialAnalysis {
  const entry = isRecord(raw) ? raw : {};
  return {
    summary: str(entry.summary),
    checks: parseChecks(entry.checks),
    costUsd: numOrNull(entry.cost_usd),
    error: strOrNull(entry.error),
  };
}

/**
 * Load the analysis map, keyed by trial DIRECTORY id.
 *
 * WHY the key looks wrong: the field is named `trial_name`, but it carries the trial's
 * FOLDER id (`"claude-opus-4-8_7"`) — NOT `result.json`'s `trial_name`
 * (`"task__fcoyMbM"`), which is the harness's internal name and joins to nothing.
 * Verified across every archive that ships this file. Keying on the harness name instead
 * produces an empty join with no error, so the analysis panel simply never appears —
 * a silent failure. Do not "fix" this to read result.json's trial_name.
 *
 * Returns an empty map when the archive carries no analysis, which is the common case.
 */
export async function loadAnalysis(
  archive: ArchiveLike,
): Promise<ReadonlyMap<TrialDirId, TrialAnalysis>> {
  const out = new Map<TrialDirId, TrialAnalysis>();
  if (!archive.has(ANALYSIS_PATH)) return out;

  const raw = await archive.jsonOrNull<unknown>(ANALYSIS_PATH);
  if (!isRecord(raw) || !Array.isArray(raw.results)) return out;

  for (const item of raw.results) {
    if (!isRecord(item)) continue;
    const dirId = strOrNull(item.trial_name);
    if (dirId === null) continue;
    out.set(dirId as TrialDirId, parseEntry(item));
  }

  return out;
}
