/**
 * The normalized domain model for Sentinel eval artifacts.
 *
 * Types only — no logic, no imports. Every structural difference between the five
 * archive families is resolved before anything here is constructed, so components
 * consume one shape regardless of which archive was dropped.
 *
 * Two rules that the rest of the codebase depends on:
 *
 *   1. `family` is a DIAGNOSTIC LABEL, never a branch condition. Components ask
 *      `capabilities.hasJudge`, not `family === 'C'`. A sixth family should degrade,
 *      not crash.
 *
 *   2. `null` means "absent / did not run" and is always distinguishable from a zero
 *      value. The harness writes `{}` and `""` for both "empty" and "never ran", so
 *      normalization collapses those to `null` and the UI renders "did not run"
 *      rather than "0".
 */

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/**
 * The trial's DIRECTORY name, e.g. `"claude-opus-4-8_7"`.
 *
 * This is the join key: `summary.agents` is keyed by its agent-slug prefix, and
 * `analyze-output.json`'s `results[].trial_name` uses this form (verified — it is NOT
 * the harness name below).
 */
export type TrialDirId = string & { readonly __brand: 'TrialDirId' };

/**
 * The harness's internal trial name from `result.json`, e.g. `"task__98QFTvL"`.
 * Display and provenance only — it joins to nothing.
 */
export type HarnessTrialName = string & { readonly __brand: 'HarnessTrialName' };

/**
 * The agent portion of a {@link TrialDirId}, e.g. `"claude-opus-4-8"`.
 * Keys into {@link ScreenSummary.agents}.
 *
 * Note the slug itself contains hyphens and digits, so it must be split on the LAST
 * underscore, never the first.
 */
export type AgentSlug = string & { readonly __brand: 'AgentSlug' };

// ---------------------------------------------------------------------------
// Archive shape
// ---------------------------------------------------------------------------

/** Structural family. Recorded for diagnostics; never branched on. */
export type Family = 'A' | 'B' | 'C' | 'D' | 'E' | 'unknown';

export type TrialPhase = 'solve' | 'validation';

/** What this archive can actually show. The API components branch on. */
export interface Capabilities {
  /** A v2 "review gate" summary is present. */
  hasGateSummary: boolean;
  /** A v1 payload with a POPULATED agents map exists somewhere. */
  hasScreenSummary: boolean;
  hasJudge: boolean;
  hasAnalysis: boolean;
  hasSolveTrials: boolean;
  hasValidationTrials: boolean;
  /** Any `agent/trajectory.json` entry exists (M2). */
  hasTrajectories: boolean;
  hasVerifiers: boolean;
}

export type DiagnosticSeverity = 'info' | 'warn' | 'error';

/**
 * A note about the archive itself — a contradiction between sources, an unrecognized
 * shape, a value we had to guess at. Surfaced in the UI rather than thrown, because
 * the corpus provably drifts and an unreadable archive is worse than a flagged one.
 */
export interface Diagnostic {
  severity: DiagnosticSeverity;
  /** Stable dotted code, e.g. `'summary.duplicate-mismatch'`. */
  code: string;
  message: string;
  detail?: unknown;
}

// ---------------------------------------------------------------------------
// Difficulty-screen summary (the "v1" payload)
// ---------------------------------------------------------------------------

export interface InvalidReason {
  reason: string;
  count: number;
}

export interface AgentAggregate {
  slug: AgentSlug;
  accuracy: number;
  nRuns: number;
  nSuccesses: number;
  nAgentTimeouts: number;
  nOtherFailures: number;
  nInvalid: number;
  nValid: number;
  invalidReasons: readonly InvalidReason[];
  /** `oracle` and `nop` are reference arms, not agents under test. */
  isReferenceArm: boolean;
}

export type TestOutcome = 'passed' | 'failed';

export interface TestResultRow {
  testId: string;
  /** One entry per run. */
  outcomes: readonly TestOutcome[];
  passRate: number;
  /** Mixed outcomes across runs. */
  flaky: boolean;
  /** Never passed in any run — the signal worth surfacing first. */
  neverPassed: boolean;
}

export interface TaskMetadata {
  category: string | null;
  subcategories: readonly string[];
  languages: readonly string[];
  codebaseSize: string | null;
  numberOfMilestones: number | null;
}

/**
 * The difficulty-screen payload. `null` at the {@link Artifact} level means the screen
 * did not run.
 *
 * Caution: `difficulty` is `""` in EVERY v2 summary, including archives where the
 * screen ran to completion. Empty difficulty is not a did-not-run signal — only an
 * empty `agents` map is.
 */
export interface ScreenSummary {
  difficulty: string | null;
  solvable: boolean;
  oracleCheckSummary: string | null;
  agents: readonly AgentAggregate[];
  tests: readonly TestResultRow[];
  textSummary: string | null;
  taskMetadata: TaskMetadata | null;
  /** Which `summary.json` this was read from, for provenance. */
  sourcePath: string;
}

// ---------------------------------------------------------------------------
// Review-gate summary (the "v2" payload)
// ---------------------------------------------------------------------------

export type StageName = 'judge' | 'difficulty_screen';

export interface StageStatus {
  name: StageName;
  ran: boolean;
  /** Tri-state: `null` when the stage did not run. */
  evalPassed: boolean | null;
  runtimeError: boolean;
  displayMessage: string | null;
}

export type Verdict = 'ok' | 'discuss' | 'remove';

/** Known tags, but the harness may emit others — widened deliberately. */
export type ReasonTag =
  | 'n/a'
  | 'coverage_gap'
  | 'oracle_spec_gap'
  | 'overreach'
  | (string & {});

/** The review-gate payload. `null` at the {@link Artifact} level means no gate ran. */
export interface GateSummary {
  blockingStage: StageName | null;
  /** Canonical order: judge, then difficulty_screen. */
  stages: readonly StageStatus[];
  verdict: Verdict | null;
  reasonTag: ReasonTag | null;
  rubricPanelJudge: boolean | null;
  /**
   * Pre-rendered 80-column ASCII report. Hard-wrapped DESTRUCTIVELY — it splits words
   * and citations mid-token — so this is a verbatim fallback view only. Build the real
   * judge UI from {@link JudgeReport.axes}.
   */
  formattedReport: string | null;
  /** Can be a 429 string even when {@link verdict} is `'ok'`. */
  judgeError: string | null;
  textSummary: string | null;
  oracleCheckSummary: string | null;
  sourcePath: string;
}

// ---------------------------------------------------------------------------
// Judge
// ---------------------------------------------------------------------------

export type JudgeId = string;

/** Canonicalized axis key — aliases already applied. */
export type AxisKey = string;

/** A `[file.ext:12-34]` reference lifted out of a justification. */
export interface Citation {
  raw: string;
  file: string;
  lineStart: number | null;
  lineEnd: number | null;
}

export interface AxisRating {
  axis: AxisKey;
  /** Pre-alias key as written in the file, for provenance. */
  rawAxis: string;
  rating: number;
  justification: string;
  severity: string | null;
  citations: readonly Citation[];
}

export interface AxisSummary {
  axis: AxisKey;
  label: string;
  /** `null` for a judge that did not rate this axis — explicitly not `0`. */
  perJudge: ReadonlyMap<JudgeId, AxisRating | null>;
  /**
   * The re-scored pair when a second round ran. Presence means "a second round
   * happened", not "the values changed" — they are sometimes identical.
   *
   * Deliberately UNATTRIBUTED: nothing in the file states that position corresponds to
   * judge order, so we must not claim who revised what.
   */
  adjudicated: readonly number[] | null;
  /** `null` when this axis is outside the intersection that `ratings.final` covers. */
  final: number | null;
  meanOfPerJudge: number | null;
  /** max - min across judges that rated it. */
  spread: number | null;
  /** `spread >= 2` — a real dispute, not ordinary rater variance. */
  disagreement: boolean;
  /** Adjudication moved the result away from the raw mean. */
  finalDivergesFromMean: boolean;
}

export interface JudgeReport {
  taskName: string | null;
  verdict: Verdict | null;
  reasonTag: ReasonTag | null;
  /** `rubric_panel_judge` — whether the panel passed. */
  passed: boolean | null;
  profile: string | null;
  /** Present even when the verdict is `'ok'`; see {@link degraded}. */
  error: string | null;
  timestamp: Date | null;
  formattedReport: string | null;
  judges: readonly JudgeId[];
  /** Union of all per-judge axes, in registry order. */
  axes: readonly AxisSummary[];
  /** The intersection — exactly the domain of `ratings.final`. */
  axesRatedByAll: readonly AxisKey[];
  coverage: { rated: number; total: number };
  /**
   * The panel errored or did not rate every axis. A single aggregate score is not
   * comparable across archives when this is true.
   */
  degraded: boolean;
  /** Files cited across all justifications — the only trace of what was reviewed. */
  reviewedFiles: readonly string[];
}

// ---------------------------------------------------------------------------
// Trials
// ---------------------------------------------------------------------------

/**
 * Outcome of a trial.
 *
 * Derived from the verifier result FIRST, because a trial can carry an exception and
 * still have been fully verified (observed: `ApiRateLimitError` alongside
 * `reward: 0.0` with all four phases complete). Status and {@link Trial.exception} are
 * independent.
 */
export type TrialStatus = 'passed' | 'failed' | 'infra_error' | 'incomplete' | 'unknown';

export type PhaseName =
  | 'environment_setup'
  | 'agent_setup'
  | 'agent_execution'
  | 'verifier';

export interface PhaseSpan {
  name: PhaseName;
  /** `false` when the run never got this far — renders as absent, not zero-length. */
  reached: boolean;
  startedAt: Date | null;
  finishedAt: Date | null;
  durationMs: number | null;
}

export interface ExceptionInfo {
  type: string;
  message: string;
  traceback: string | null;
  occurredAt: Date | null;
  /** Path to the raw `exception.txt`, when the archive carries one. */
  rawTextPath: string | null;
}

export interface TokenUsage {
  inputTokens: number;
  cacheTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface VerifierTest {
  name: string;
  rawName: string;
  status: 'PASSED' | 'FAILED';
  source: string;
}

export interface VerifierReport {
  parserFramework: string | null;
  rawExitCode: number | null;
  success: boolean;
  infrastructureError: string | null;
  reward: number | null;
  requiredTestsCount: number;
  passedTestsCount: number;
  requiredTests: readonly string[];
  passedRequiredTests: readonly string[];
  /** The money view: which required test blocked this trial. */
  missingRequiredTests: readonly string[];
  /** Pass-to-pass regressions. */
  unexpectedFailures: readonly string[];
  /** Only emitted by some harness versions. */
  unparsedProcessFailure: boolean | null;
  tests: readonly VerifierTest[];
  /** Parsed from `reward.txt`, which contains an integer with a trailing newline. */
  rewardTxt: number | null;
  stdout: string | null;
  stderr: string | null;
}

export interface AnalysisCheck {
  id: string;
  outcome: 'pass' | 'fail';
  explanation: string;
}

/** Post-hoc LLM analysis of a failed trial, joined by {@link TrialDirId}. */
export interface TrialAnalysis {
  summary: string;
  checks: readonly AnalysisCheck[];
  costUsd: number | null;
  error: string | null;
}

export interface Trial {
  dirId: TrialDirId;
  phase: TrialPhase;
  agentSlug: AgentSlug;
  index: number;
  /** e.g. `"difficulty_screen/logs/solve/claude-opus-4-8_7/"` — always trailing-slashed. */
  basePath: string;

  harnessTrialName: HarnessTrialName | null;
  taskName: string | null;
  /** `result.json` agent_info.name: `claude-code` | `codex` | `oracle` | `nop`. */
  agentName: string | null;
  agentVersion: string | null;
  modelName: string | null;

  status: TrialStatus;
  reward: number | null;
  /** Orthogonal to {@link status} — a trial can be both verified and exceptional. */
  exception: ExceptionInfo | null;

  /** Always four entries, in canonical order. */
  phases: readonly PhaseSpan[];
  startedAt: Date | null;
  finishedAt: Date | null;
  wallDurationMs: number | null;

  usage: TokenUsage | null;
  verifier: VerifierReport | null;

  hasAgentDir: boolean;
  trajectoryPath: string | null;
  /** Uncompressed size, so the UI can warn before opening a multi-megabyte trace. */
  trajectoryBytes: number | null;
  /** `claude-code.txt` | `codex.txt` | `oracle.txt`. */
  flatLogPath: string | null;
  sessionPaths: readonly string[];
  trialLogPath: string | null;

  analysis: TrialAnalysis | null;
}

// ---------------------------------------------------------------------------
// Triage
// ---------------------------------------------------------------------------

export interface TrialCounters {
  trials: number;
  passed: number;
  failed: number;
  infraErrors: number;
  incomplete: number;
}

/**
 * The overall fate of the submission.
 *
 * Distinct from {@link Verdict}, which is only the rubric panel's opinion. An archive
 * can carry `verdict: 'ok'` (the judge passed it) while `blocking_stage` names a LATER
 * stage that halted the pipeline — so the judge said yes and the submission was still
 * blocked. Reporting the judge's verdict as the headline would show a green OK for a
 * blocked submission.
 */
export type TriageOutcome = 'passed' | 'blocked' | 'no_gate';

/** Everything the landing view renders. Its only data source. */
export interface TriageVerdict {
  /** What actually happened to the submission. Lead with this. */
  outcome: TriageOutcome;
  /** The rubric panel's own verdict — a supporting fact, not the headline. */
  headline: Verdict | 'no_gate';
  reasonTag: ReasonTag | null;
  blockingStage: StageName | null;
  /** One-line plain-language summary of what happened. */
  oneLine: string;
  stages: readonly StageStatus[];
  counters: TrialCounters;
  warnings: readonly Diagnostic[];
}

// ---------------------------------------------------------------------------
// Root
// ---------------------------------------------------------------------------

export interface Artifact {
  fileName: string;
  fileSize: number;
  family: Family;
  capabilities: Capabilities;
  /** `''` or `'difficulty_screen/logs/'`. Never hand-build a trial path; use paths.ts. */
  trialRoot: string;

  gate: GateSummary | null;
  screen: ScreenSummary | null;
  judge: JudgeReport | null;
  triage: TriageVerdict;

  trials: readonly Trial[];
  trialsByDirId: ReadonlyMap<TrialDirId, Trial>;
  trialsByHarnessName: ReadonlyMap<HarnessTrialName, TrialDirId>;

  diagnostics: readonly Diagnostic[];
  builtAt: Date;
}
