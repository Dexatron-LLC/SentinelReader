/**
 * Cross-source consistency checks.
 *
 * The harness writes the same facts in several places and they do not always agree.
 * Rather than silently picking a winner, we surface the disagreement as a
 * {@link Diagnostic} and let the reader decide — a triage tool that quietly reconciles
 * contradictory evidence is worse than one that shows the contradiction.
 *
 * Nothing here throws. Every check degrades to "no diagnostic" when its inputs are
 * absent.
 */

import type {
  Diagnostic,
  GateSummary,
  JudgeReport,
  ScreenSummary,
  Trial,
} from './types';

export interface ReconcileInput {
  gate: GateSummary | null;
  screen: ScreenSummary | null;
  judge: JudgeReport | null;
  trials: readonly Trial[];
  /** Every `summary.json` found, for the duplicate check. */
  summaryCandidates: readonly string[];
  /** Raw text of each candidate, keyed by path, when cheaply available. */
  summaryTexts?: ReadonlyMap<string, string>;
}

export function reconcile(input: ReconcileInput): readonly Diagnostic[] {
  return [
    ...checkDuplicateSummaries(input),
    ...checkInvalidVersusScored(input),
    ...checkJudgeCoverage(input),
    ...checkVerdictVersusStages(input),
    ...checkTrialsWithoutSummary(input),
    ...checkOracleArms(input),
  ];
}

/**
 * Family C carries the difficulty-screen summary at two paths. They are byte-identical
 * in every archive seen so far, and no rule exists for which wins if they diverge — so
 * if they ever do, say so loudly instead of picking one.
 */
function checkDuplicateSummaries(input: ReconcileInput): Diagnostic[] {
  const texts = input.summaryTexts;
  if (!texts || texts.size < 2) return [];

  const byContent = new Map<string, string[]>();
  for (const [path, text] of texts) {
    const existing = byContent.get(text);
    if (existing) existing.push(path);
    else byContent.set(text, [path]);
  }

  if (byContent.size <= 1) return [];

  return [
    {
      severity: 'warn',
      code: 'summary.duplicate-mismatch',
      message:
        `This archive contains ${texts.size} summary files with ${byContent.size} ` +
        'distinct contents. The shallowest path was used; the others may disagree.',
      detail: Array.from(byContent.values()),
    },
  ];
}

/**
 * The accounting conflict.
 *
 * `summary.agents[slug].n_invalid` excludes a run from the accuracy denominator, while
 * the same trial's `result.json` records a scored failure with `reward: 0.0`. Both are
 * honest; they answer different questions. A reader comparing "0% accuracy" against
 * "4 failed trials" needs to know they are not the same claim.
 */
function checkInvalidVersusScored(input: ReconcileInput): Diagnostic[] {
  const { screen, trials } = input;
  if (!screen || trials.length === 0) return [];

  const out: Diagnostic[] = [];

  for (const agent of screen.agents) {
    if (agent.nInvalid === 0) continue;

    const scored = trials.filter(
      (t) =>
        t.agentSlug === agent.slug &&
        (t.status === 'passed' || t.status === 'failed'),
    );
    if (scored.length === 0) continue;

    const expectedScored = agent.nValid;
    if (scored.length <= expectedScored) continue;

    out.push({
      severity: 'info',
      code: 'counts.invalid-vs-scored',
      message:
        `Summary reports ${agent.nInvalid} invalid ${agent.slug} run(s) excluded from ` +
        `accuracy, but ${scored.length} ${agent.slug} trial(s) carry a verifier score. ` +
        'Accuracy and the trial table are counting different things.',
      detail: {
        slug: agent.slug,
        nInvalid: agent.nInvalid,
        nValid: agent.nValid,
        scoredTrials: scored.length,
        invalidReasons: agent.invalidReasons,
      },
    });
  }

  return out;
}

/**
 * A panel that errored or did not rate every axis still returns a verdict. Whether that
 * verdict is trustworthy is a judgement call we are not equipped to make, so we flag it
 * and leave the verdict standing.
 */
function checkJudgeCoverage(input: ReconcileInput): Diagnostic[] {
  const { judge } = input;
  if (!judge) return [];

  const out: Diagnostic[] = [];

  if (judge.error) {
    out.push({
      severity: 'warn',
      code: 'judge.errored',
      message:
        `The judge recorded an error but still returned a verdict of ` +
        `"${judge.verdict ?? 'unknown'}". Treat the verdict with caution.`,
      detail: judge.error,
    });
  }

  if (judge.coverage.rated < judge.coverage.total) {
    out.push({
      severity: 'warn',
      code: 'judge.partial-coverage',
      message:
        `Only ${judge.coverage.rated} of ${judge.coverage.total} axes were rated by ` +
        'every judge. The panel score covers just those axes, so it is not comparable ' +
        'to a fully-rated archive.',
      detail: { axesRatedByAll: judge.axesRatedByAll },
    });
  }

  return out;
}

/** The gate's own bookkeeping should agree with the stage it says blocked. */
function checkVerdictVersusStages(input: ReconcileInput): Diagnostic[] {
  const { gate } = input;
  if (!gate?.blockingStage) return [];

  const blocking = gate.stages.find((s) => s.name === gate.blockingStage);
  if (!blocking) {
    return [
      {
        severity: 'warn',
        code: 'gate.unknown-blocking-stage',
        message: `Summary names "${gate.blockingStage}" as the blocking stage, but no such stage is recorded.`,
      },
    ];
  }

  if (blocking.evalPassed === true) {
    return [
      {
        severity: 'warn',
        code: 'gate.blocking-stage-passed',
        message: `Stage "${blocking.name}" is named as blocking but is recorded as passed.`,
        detail: blocking,
      },
    ];
  }

  /*
   * Not a contradiction — a distinction worth stating.
   *
   * `verdict` is the RUBRIC PANEL's opinion; `blocking_stage` is where the PIPELINE
   * halted. A submission the judge passed can still be stopped by a later stage, so
   * "ok" and "blocked" coexist legitimately. Say so, because a reader who sees only
   * the word "ok" will otherwise assume the task is through.
   */
  if (gate.verdict === 'ok' && gate.blockingStage !== 'judge') {
    return [
      {
        severity: 'info',
        code: 'gate.passed-judge-blocked-later',
        message:
          `The rubric panel returned "ok", but the pipeline was blocked at ` +
          `"${gate.blockingStage}". The judge's verdict is not the submission's outcome.`,
        detail: blocking,
      },
    ];
  }

  return [];
}

/** Family B: trials on disk with no summary to aggregate them. */
function checkTrialsWithoutSummary(input: ReconcileInput): Diagnostic[] {
  const { screen, gate, trials } = input;
  if (trials.length === 0 || screen || gate) return [];

  return [
    {
      severity: 'info',
      code: 'summary.absent',
      message:
        `This archive has ${trials.length} trial(s) but no summary file. ` +
        'Aggregate figures are computed from the trials themselves.',
    },
  ];
}

/**
 * The reference arms are the experiment's control. An oracle that fails, or a nop that
 * passes, means the task itself is broken — a more important signal than any agent's
 * score, and easy to miss in a long table.
 */
function checkOracleArms(input: ReconcileInput): Diagnostic[] {
  const out: Diagnostic[] = [];

  const oracles = input.trials.filter((t) => t.agentSlug === 'oracle');
  const scoredOracles = oracles.filter(
    (t) => t.status === 'passed' || t.status === 'failed',
  );
  const failedOracles = scoredOracles.filter((t) => t.status === 'failed');
  if (failedOracles.length > 0) {
    out.push({
      severity: 'error',
      code: 'oracle.failed',
      message:
        `${failedOracles.length} of ${scoredOracles.length} oracle run(s) failed. ` +
        'The golden patch should always pass — the task or its tests are broken.',
      detail: failedOracles.map((t) => t.dirId),
    });
  }

  const passedNops = input.trials.filter(
    (t) => t.agentSlug === 'nop' && t.status === 'passed',
  );
  if (passedNops.length > 0) {
    out.push({
      severity: 'error',
      code: 'nop.passed',
      message:
        `${passedNops.length} no-op run(s) passed. The tests do not actually verify ` +
        'the requested change.',
      detail: passedNops.map((t) => t.dirId),
    });
  }

  return out;
}
