/**
 * Family detection from the entry-name list alone — no file reads.
 *
 * `family` exists for diagnostics and support conversations ("this is a family D
 * archive"). It is NOT a branch condition: components read {@link Capabilities}, so an
 * archive shape nobody has seen yet still renders whatever it does contain instead of
 * crashing or being mislabelled.
 */

import { deriveTrialRoot, hasPhase } from './paths';
import type { Capabilities, Family } from './types';

export const SUMMARY_PATH = 'summary.json';
export const JUDGE_PATH = 'judge/rubric_panel_judge.json';
export const ANALYSIS_PATH = 'analyze-output.json';
export const SCREEN_SUMMARY_PATH = 'difficulty_screen/summary.json';
export const NESTED_SCREEN_SUMMARY_PATH = 'difficulty_screen/logs/summary.json';

export interface FamilyDetection {
  family: Family;
  capabilities: Capabilities;
  trialRoot: string;
}

/**
 * Classify an archive.
 *
 *   A  root summary + flat solve/ + validation/          (+ analyze-output.json)
 *   B  validation/ only, NO summary at all
 *   C  judge/ + gate summary + full nested trial tree
 *   D  judge/ + gate summary + nested validation only
 *   E  judge/ + gate summary, no trials whatsoever
 *
 * Anything else is `'unknown'` — still fully populated from whatever it holds.
 */
export function detectFamily(names: readonly string[]): FamilyDetection {
  const nameSet = new Set(names);
  const trialRoot = deriveTrialRoot(names);

  const hasJudge = nameSet.has(JUDGE_PATH);
  const hasRootSummary = nameSet.has(SUMMARY_PATH);
  const hasAnalysis = nameSet.has(ANALYSIS_PATH);
  const hasSolveTrials = hasPhase(names, trialRoot, 'solve');
  const hasValidationTrials = hasPhase(names, trialRoot, 'validation');
  const hasTrials = hasSolveTrials || hasValidationTrials;

  const family = classify({
    hasJudge,
    hasRootSummary,
    hasSolveTrials,
    hasValidationTrials,
    hasTrials,
  });

  // Suffix scans rather than exact paths: these live inside trial directories whose
  // depth varies with trialRoot.
  const hasTrajectories = names.some((n) => n.endsWith('/agent/trajectory.json'));
  const hasVerifiers = names.some((n) => n.includes('/verifier/'));

  return {
    family,
    trialRoot,
    capabilities: {
      // Whether the gate/screen summaries are USABLE is decided by summary.ts once it
      // reads them; these flags only claim a candidate file exists.
      hasGateSummary: hasJudge && hasRootSummary,
      hasScreenSummary:
        hasRootSummary ||
        nameSet.has(SCREEN_SUMMARY_PATH) ||
        nameSet.has(NESTED_SCREEN_SUMMARY_PATH),
      hasJudge,
      hasAnalysis,
      hasSolveTrials,
      hasValidationTrials,
      hasTrajectories,
      hasVerifiers,
    },
  };
}

function classify(f: {
  hasJudge: boolean;
  hasRootSummary: boolean;
  hasSolveTrials: boolean;
  hasValidationTrials: boolean;
  hasTrials: boolean;
}): Family {
  if (f.hasJudge) {
    if (!f.hasTrials) return 'E';
    if (f.hasSolveTrials) return 'C';
    return 'D';
  }

  if (!f.hasRootSummary) {
    // No judge, no summary — only meaningful if there are trials to show.
    return f.hasTrials ? 'B' : 'unknown';
  }

  return f.hasTrials ? 'A' : 'unknown';
}

/** Human label for the diagnostics panel. */
export function describeFamily(family: Family): string {
  switch (family) {
    case 'A':
      return 'Difficulty run (flat solve + validation)';
    case 'B':
      return 'Validation stub (no summary)';
    case 'C':
      return 'Review gate with full difficulty screen';
    case 'D':
      return 'Review gate, screen halted in validation';
    case 'E':
      return 'Judge only (no trials)';
    default:
      return 'Unrecognized archive shape';
  }
}
