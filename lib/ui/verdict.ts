/**
 * The single place a status becomes a colour.
 *
 * Every badge, chip, bar and banner resolves its appearance here, so the palette stays
 * coherent and "what does amber mean" has exactly one answer. Components receive a
 * semantic `tone` and map it to Tailwind classes via {@link toneClasses}; they never
 * pick colours themselves.
 */

import { humanizeSlug } from './format';
import type {
  DiagnosticSeverity,
  ReasonTag,
  TriageOutcome,
  TrialStatus,
  Verdict,
} from '../domain/types';

/**
 * Semantic tones, not colours.
 *
 * `neutral` is the important one: it means "this did not run", which must never be
 * styled as a failure. A stage that never executed is not a red stage.
 */
export type Tone = 'positive' | 'caution' | 'negative' | 'neutral' | 'info';

export interface Appearance {
  label: string;
  tone: Tone;
  /** Short glyph for dense rows. Text, not an icon font. */
  glyph: string;
  /** One-line explanation for a tooltip. */
  hint?: string;
}

// ---------------------------------------------------------------------------
// Tailwind mappings
// ---------------------------------------------------------------------------

/** Filled badge — for the headline verdict and status chips. */
export function toneClasses(tone: Tone): string {
  switch (tone) {
    case 'positive':
      return 'bg-emerald-500/12 text-emerald-700 ring-emerald-600/25 dark:text-emerald-300 dark:ring-emerald-400/25';
    case 'caution':
      return 'bg-amber-500/12 text-amber-700 ring-amber-600/25 dark:text-amber-300 dark:ring-amber-400/25';
    case 'negative':
      return 'bg-rose-500/12 text-rose-700 ring-rose-600/25 dark:text-rose-300 dark:ring-rose-400/25';
    case 'info':
      return 'bg-sky-500/12 text-sky-700 ring-sky-600/25 dark:text-sky-300 dark:ring-sky-400/25';
    default:
      return 'bg-zinc-500/10 text-zinc-600 ring-zinc-500/20 dark:text-zinc-400 dark:ring-zinc-400/20';
  }
}

/** Solid fill — for waterfall segments and matrix cells. */
export function toneFill(tone: Tone): string {
  switch (tone) {
    case 'positive':
      return 'bg-emerald-500';
    case 'caution':
      return 'bg-amber-500';
    case 'negative':
      return 'bg-rose-500';
    case 'info':
      return 'bg-sky-500';
    default:
      return 'bg-zinc-300 dark:bg-zinc-700';
  }
}

/** Text only — for inline emphasis inside prose. */
export function toneText(tone: Tone): string {
  switch (tone) {
    case 'positive':
      return 'text-emerald-700 dark:text-emerald-300';
    case 'caution':
      return 'text-amber-700 dark:text-amber-300';
    case 'negative':
      return 'text-rose-700 dark:text-rose-300';
    case 'info':
      return 'text-sky-700 dark:text-sky-300';
    default:
      return 'text-zinc-500 dark:text-zinc-400';
  }
}

// ---------------------------------------------------------------------------
// Domain → appearance
// ---------------------------------------------------------------------------

/**
 * The submission's actual fate — what the landing banner leads with.
 *
 * Kept separate from {@link verdictAppearance} because the rubric panel's verdict and
 * the pipeline's outcome are different facts, and an archive can carry a passing
 * verdict alongside a blocking stage.
 */
export function outcomeAppearance(outcome: TriageOutcome): Appearance {
  switch (outcome) {
    case 'passed':
      return {
        label: 'PASSED',
        tone: 'positive',
        glyph: '✓',
        hint: 'Cleared every stage of the review gate.',
      };
    case 'blocked':
      return {
        label: 'BLOCKED',
        tone: 'negative',
        glyph: '✕',
        hint: 'The pipeline stopped before completing.',
      };
    default:
      return {
        label: 'NO REVIEW GATE',
        tone: 'neutral',
        glyph: '–',
        hint: 'This archive predates the review gate, or ran only the difficulty screen.',
      };
  }
}

export function verdictAppearance(verdict: Verdict | 'no_gate' | null): Appearance {
  switch (verdict) {
    case 'ok':
      return {
        label: 'OK',
        tone: 'positive',
        glyph: '✓',
        hint: 'The review gate passed this submission.',
      };
    case 'discuss':
      return {
        label: 'DISCUSS',
        tone: 'caution',
        glyph: '!',
        hint: 'Needs revision before it can be accepted.',
      };
    case 'remove':
      return {
        label: 'REMOVE',
        tone: 'negative',
        glyph: '✕',
        hint: 'The panel recommends dropping this task.',
      };
    case 'no_gate':
      return {
        label: 'NO REVIEW GATE',
        tone: 'neutral',
        glyph: '–',
        hint: 'This archive predates the review gate, or ran only the difficulty screen.',
      };
    default:
      return { label: 'Unknown', tone: 'neutral', glyph: '?' };
  }
}

export function trialStatusAppearance(status: TrialStatus): Appearance {
  switch (status) {
    case 'passed':
      return { label: 'Passed', tone: 'positive', glyph: '✓', hint: 'reward 1.0' };
    case 'failed':
      return {
        label: 'Failed',
        tone: 'negative',
        glyph: '✕',
        // Worth saying out loud: a failed trial may ALSO carry an exception.
        hint: 'Verified and scored zero.',
      };
    case 'infra_error':
      return {
        label: 'Infra error',
        tone: 'caution',
        glyph: '⚡',
        hint: 'Never reached the verifier — the harness itself failed.',
      };
    case 'incomplete':
      return {
        label: 'Incomplete',
        tone: 'neutral',
        glyph: '·',
        hint: 'No verifier result and no exception recorded.',
      };
    default:
      return { label: 'Unknown', tone: 'neutral', glyph: '?' };
  }
}

/**
 * A stage's appearance.
 *
 * `ran: false` deliberately yields `neutral`, never `negative` — "the difficulty screen
 * never ran because the judge blocked first" is a normal outcome, not a failure of the
 * screen.
 */
export function stageAppearance(stage: {
  ran: boolean;
  evalPassed: boolean | null;
  runtimeError: boolean;
}): Appearance {
  if (!stage.ran) {
    return { label: 'Did not run', tone: 'neutral', glyph: '–' };
  }
  if (stage.runtimeError) {
    return { label: 'Runtime error', tone: 'caution', glyph: '⚡' };
  }
  if (stage.evalPassed === true) {
    return { label: 'Passed', tone: 'positive', glyph: '✓' };
  }
  if (stage.evalPassed === false) {
    return { label: 'Blocked', tone: 'negative', glyph: '✕' };
  }
  return { label: 'Ran', tone: 'info', glyph: '·' };
}

export function severityAppearance(severity: DiagnosticSeverity): Appearance {
  switch (severity) {
    case 'error':
      return { label: 'Error', tone: 'negative', glyph: '✕' };
    case 'warn':
      return { label: 'Warning', tone: 'caution', glyph: '!' };
    default:
      return { label: 'Note', tone: 'info', glyph: 'i' };
  }
}

/** A rubric rating out of 5. Below 3 is the band the judges treat as a problem. */
export function ratingTone(rating: number | null): Tone {
  if (rating == null || !Number.isFinite(rating)) return 'neutral';
  if (rating >= 4.5) return 'positive';
  if (rating >= 3.5) return 'info';
  if (rating >= 2.5) return 'caution';
  return 'negative';
}

const REASON_TAG_LABELS: Readonly<Record<string, string>> = {
  'n/a': 'No specific reason',
  coverage_gap: 'Coverage gap',
  oracle_spec_gap: 'Oracle/spec gap',
  overreach: 'Overreach',
};

export function reasonTagLabel(tag: ReasonTag | null): string | null {
  if (!tag) return null;
  return REASON_TAG_LABELS[tag] ?? humanizeSlug(tag);
}

/** `oracle` and `nop` are controls, not contestants — the UI marks them as such. */
export function referenceArmHint(slug: string): string | null {
  if (slug === 'oracle') return 'Reference arm — applies the golden patch, expected to pass.';
  if (slug === 'nop') return 'Reference arm — does nothing, expected to fail.';
  return null;
}
