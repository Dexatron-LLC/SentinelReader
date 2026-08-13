/**
 * Triage: reduce a whole archive to the question a reader actually opened it to answer
 * — what happened, and does it need my attention?
 *
 * This is the landing view's ONLY data source. If a fact belongs on the first screen,
 * it belongs in {@link TriageVerdict}; the dashboard component should never reach past
 * this into the raw summaries.
 */

import { pluralize } from '../ui/format';
import type {
  Diagnostic,
  GateSummary,
  JudgeReport,
  ScreenSummary,
  StageStatus,
  Trial,
  TrialCounters,
  TriageOutcome,
  TriageVerdict,
} from './types';

export interface TriageInput {
  gate: GateSummary | null;
  screen: ScreenSummary | null;
  judge: JudgeReport | null;
  trials: readonly Trial[];
  diagnostics: readonly Diagnostic[];
}

export function buildTriage(input: TriageInput): TriageVerdict {
  const { gate, screen, judge, trials, diagnostics } = input;

  const counters = countTrials(trials);
  const stages = gate?.stages ?? inferStages(screen, judge);

  // The gate is authoritative when present; the judge file is the fallback, since
  // family-E archives carry both and they agree.
  const headline = gate?.verdict ?? judge?.verdict ?? 'no_gate';

  return {
    outcome: deriveOutcome(gate, judge),
    headline,
    reasonTag: gate?.reasonTag ?? judge?.reasonTag ?? null,
    blockingStage: gate?.blockingStage ?? null,
    oneLine: buildOneLine({ gate, screen, judge, counters }),
    stages,
    counters,
    // Only warnings and errors reach the landing view; info-level notes live in the
    // diagnostics panel so the first screen stays about the verdict.
    warnings: diagnostics.filter((d) => d.severity !== 'info'),
  };
}

/**
 * What actually happened to the submission.
 *
 * `blocking_stage` is the authority, NOT `verdict`. Observed in the corpus: a summary
 * with `verdict: 'ok'` and `rubric_panel_judge: true` — the rubric panel passed it —
 * alongside `blocking_stage: 'difficulty_screen'`, whose own `text_summary` opens with
 * "Blocked at the difficulty screen". The judge said yes; the pipeline still stopped.
 *
 * Leading with the verdict there would paint a blocked submission green.
 */
function deriveOutcome(
  gate: GateSummary | null,
  judge: JudgeReport | null,
): TriageOutcome {
  if (gate) {
    if (gate.blockingStage !== null) return 'blocked';
    // No blocking stage recorded: fall back to the stages themselves, then the verdict.
    if (gate.stages.some((s) => s.ran && s.evalPassed === false)) return 'blocked';
    return gate.verdict === 'ok' ? 'passed' : 'blocked';
  }

  // No gate: a standalone judge report still decides the submission's fate.
  if (judge) return judge.verdict === 'ok' ? 'passed' : 'blocked';

  return 'no_gate';
}

function countTrials(trials: readonly Trial[]): TrialCounters {
  const counters: TrialCounters = {
    trials: trials.length,
    passed: 0,
    failed: 0,
    infraErrors: 0,
    incomplete: 0,
  };

  for (const trial of trials) {
    switch (trial.status) {
      case 'passed':
        counters.passed += 1;
        break;
      case 'failed':
        counters.failed += 1;
        break;
      case 'infra_error':
        counters.infraErrors += 1;
        break;
      default:
        counters.incomplete += 1;
        break;
    }
  }

  return counters;
}

/**
 * Archives without a review gate (families A and B) still ran stages — we just have to
 * infer them from what is present, so the stage strip renders consistently everywhere
 * instead of vanishing on half the corpus.
 */
function inferStages(
  screen: ScreenSummary | null,
  judge: JudgeReport | null,
): readonly StageStatus[] {
  const stages: StageStatus[] = [];

  if (judge) {
    stages.push({
      name: 'judge',
      ran: true,
      evalPassed: judge.passed,
      runtimeError: judge.error !== null,
      displayMessage: null,
    });
  }

  stages.push({
    name: 'difficulty_screen',
    ran: screen !== null,
    evalPassed: screen ? screen.solvable : null,
    runtimeError: false,
    displayMessage: null,
  });

  return stages;
}

function buildOneLine(args: {
  gate: GateSummary | null;
  screen: ScreenSummary | null;
  judge: JudgeReport | null;
  counters: TrialCounters;
}): string {
  const { gate, screen, judge, counters } = args;

  // A blocked submission: say what blocked it and why, because that is the whole story.
  if (gate?.blockingStage) {
    const stage = gate.blockingStage === 'judge' ? 'the agentic judge' : 'the difficulty screen';
    const reason = gate.reasonTag && gate.reasonTag !== 'n/a' ? ` (${gate.reasonTag})` : '';

    // The judge can pass a submission that a LATER stage then blocks. Saying only
    // "blocked" would bury the fact that the rubric panel had no objection — and
    // saying only "ok" would hide that it never got through.
    const judgePassed =
      gate.verdict === 'ok' &&
      gate.blockingStage !== 'judge';

    return judgePassed
      ? `Blocked at ${stage}, after the rubric panel passed it.`
      : `Blocked at ${stage}${reason}.`;
  }

  if (gate?.verdict === 'ok') {
    const caveat = gate.judgeError
      ? ' The judge recorded an error, so treat this with caution.'
      : '';
    return counters.trials > 0
      ? `Passed the review gate. ${describeTrials(counters)}.${caveat}`
      : `Passed the review gate.${caveat}`;
  }

  if (judge && !gate) {
    return `Judge verdict: ${judge.verdict ?? 'unknown'}. No difficulty screen in this archive.`;
  }

  if (screen) {
    const difficulty = screen.difficulty ? `Difficulty ${screen.difficulty}. ` : '';
    const solvable = screen.solvable ? 'Solvable' : 'Not solved by any agent run';
    return `${difficulty}${solvable}. ${describeTrials(counters)}.`;
  }

  if (counters.trials > 0) {
    return `No summary in this archive. ${describeTrials(counters)}.`;
  }

  return 'This archive contains no summary, judge report, or trials.';
}

function describeTrials(counters: TrialCounters): string {
  if (counters.trials === 0) return 'No trials';

  const parts: string[] = [];
  if (counters.passed > 0) parts.push(`${counters.passed} passed`);
  if (counters.failed > 0) parts.push(`${counters.failed} failed`);
  if (counters.infraErrors > 0) parts.push(`${counters.infraErrors} infra error${counters.infraErrors === 1 ? '' : 's'}`);
  if (counters.incomplete > 0) parts.push(`${counters.incomplete} incomplete`);

  return `${pluralize(counters.trials, 'trial')}: ${parts.join(', ')}`;
}
