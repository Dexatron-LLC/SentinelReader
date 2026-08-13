/**
 * Trial normalization — one {@link Trial} per trial directory.
 *
 * Reads `result.json` plus the presence/absence of the sibling files (`exception.txt`,
 * `agent/`, `trial.log`) and folds in the verifier report and the post-hoc analysis.
 *
 * Three facts drive the shape of this file and each is counter-intuitive enough that a
 * future reader will be tempted to "simplify" it into a bug. They are commented at their
 * point of use: status vs. exception orthogonality ({@link deriveTrialStatus}), the
 * analysis join key (see `analysis.ts`), and always emitting four phases
 * ({@link buildPhases}).
 *
 * Browser-only — no Node imports. All I/O goes through the injected `ArchiveLike`, which
 * is declared structurally in `verifier.ts` so `lib/domain` never depends on `lib/zip`.
 */

import { listTrialDirs, parseTrialPath, splitAgentSlug, trialBasePath, trialPath } from './paths';
import type {
  ExceptionInfo,
  HarnessTrialName,
  PhaseName,
  PhaseSpan,
  TokenUsage,
  Trial,
  TrialAnalysis,
  TrialDirId,
  TrialPhase,
  TrialStatus,
} from './types';
import type { ArchiveLike } from './verifier';
import {
  isRecord,
  loadVerifierReport,
  num,
  numOrNull,
  parseTimestamp,
  str,
  strOrNull,
} from './verifier';

function spanMs(start: Date | null, end: Date | null): number | null {
  if (start === null || end === null) return null;
  return end.getTime() - start.getTime();
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

/**
 * Derive the trial outcome.
 *
 * WHY the verifier is checked FIRST, before any exception: status and exception are
 * ORTHOGONAL in this corpus. Trials exist that carry `exception.txt`, a populated
 * `exception_info` (`ApiRateLimitError`), a complete `verifier/` directory, all four
 * phases finished, AND `reward: 0.0`. The agent hit a rate limit, the harness recorded
 * it, and verification still ran to completion on whatever the agent had produced. Such
 * a trial is `failed`, not `infra_error` — it has a real, comparable result.
 *
 * Collapsing these two into "exception ⇒ infra_error" would silently reclassify every
 * rate-limited-but-verified trial as infrastructure noise and remove it from the pass
 * rate. `Trial.exception` is populated independently, so nothing is lost by keeping the
 * exception out of this decision.
 */
export function deriveTrialStatus(
  hasVerifierResult: boolean,
  reward: number | null,
  hasException: boolean,
): TrialStatus {
  if (hasVerifierResult) return reward === 1 ? 'passed' : 'failed';
  if (hasException) return 'infra_error';
  return 'incomplete';
}

// ---------------------------------------------------------------------------
// Phases
// ---------------------------------------------------------------------------

/** Canonical order — the waterfall renders these left to right in exactly this order. */
const PHASE_ORDER: readonly PhaseName[] = [
  'environment_setup',
  'agent_setup',
  'agent_execution',
  'verifier',
];

const UNREACHED_PHASE = {
  reached: false,
  startedAt: null,
  finishedAt: null,
  durationMs: null,
} as const;

/**
 * Always emit all four phases, in canonical order.
 *
 * WHY the never-reached ones are emitted rather than omitted: the harness writes `null`
 * for a phase it never got to (a trial that died in `environment_setup` has
 * `agent_setup`, `agent_execution` and `verifier` all `null`). Omitting them would make
 * the waterfall re-index and slide the remaining bars leftwards, so a crashed trial would
 * look like a short successful one. Emitting them with `reached: false` and null times
 * lets the UI draw them as ABSENT — which is the actual finding — and keeps every trial's
 * waterfall on the same four-column grid regardless of how far it got. `reached: false`
 * is also distinct from a zero-length bar, which is what a real instant phase looks like
 * (`nop`'s `agent_setup` legitimately spans 38 microseconds).
 */
function buildPhases(result: Record<string, unknown>): readonly PhaseSpan[] {
  return PHASE_ORDER.map((name): PhaseSpan => {
    const raw = result[name];
    // `{}` is the harness's other spelling of "never ran"; treat it as absent too.
    if (!isRecord(raw) || Object.keys(raw).length === 0) {
      return { name, ...UNREACHED_PHASE };
    }

    const startedAt = parseTimestamp(raw.started_at);
    const finishedAt = parseTimestamp(raw.finished_at);
    return { name, reached: true, startedAt, finishedAt, durationMs: spanMs(startedAt, finishedAt) };
  });
}

// ---------------------------------------------------------------------------
// Exception
// ---------------------------------------------------------------------------

/** `ExceptionType: message` — the last line of a Python traceback. */
const TRACEBACK_TAIL_RE = /^([A-Za-z_][\w.]*)\s*:\s*([\s\S]*)$/;

/**
 * Best-effort structure for a trial that shipped `exception.txt` but no
 * `exception_info`. Python's traceback ends with `Module.ExceptionType: message`, so the
 * last non-empty line is the only place a type name can be recovered from.
 */
function parseRawException(text: string, rawTextPath: string): ExceptionInfo {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  const last = lines.length > 0 ? lines[lines.length - 1].trim() : '';
  const match = TRACEBACK_TAIL_RE.exec(last);
  const dotted = match?.[1] ?? '';

  return {
    type: dotted === '' ? 'UnknownException' : (dotted.split('.').pop() ?? dotted),
    message: match?.[2] ?? last,
    traceback: text,
    occurredAt: null,
    rawTextPath,
  };
}

function buildException(
  raw: unknown,
  rawTextPath: string | null,
  rawText: string | null,
): ExceptionInfo | null {
  // The structured record is preferred; `exception.txt` and
  // `exception_info.exception_traceback` are usually byte-identical, and only the
  // structured form carries a type, a message and a timestamp as separate fields.
  if (isRecord(raw) && Object.keys(raw).length > 0) {
    return {
      type: str(raw.exception_type, 'UnknownException'),
      message: str(raw.exception_message),
      traceback: strOrNull(raw.exception_traceback),
      occurredAt: parseTimestamp(raw.occurred_at),
      // Recorded even though the traceback is already inlined, so the UI can offer the
      // verbatim file alongside the parsed view.
      rawTextPath,
    };
  }

  if (rawTextPath !== null && rawText !== null) {
    return parseRawException(rawText, rawTextPath);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Usage
// ---------------------------------------------------------------------------

/**
 * `agent_result` is `null` for crashed trials, and for `oracle`/`nop` it is present but
 * with every numeric field `null` — "not measured", not "measured as zero". Both collapse
 * to a `null` usage so the UI renders "did not run" rather than a misleading `$0.00`.
 */
function buildUsage(raw: unknown): TokenUsage | null {
  if (!isRecord(raw)) return null;

  const fields = [raw.n_input_tokens, raw.n_cache_tokens, raw.n_output_tokens, raw.cost_usd];
  if (fields.every((v) => numOrNull(v) === null)) return null;

  return {
    inputTokens: num(raw.n_input_tokens),
    cacheTokens: num(raw.n_cache_tokens),
    outputTokens: num(raw.n_output_tokens),
    costUsd: num(raw.cost_usd),
  };
}

// ---------------------------------------------------------------------------
// Agent artifacts
// ---------------------------------------------------------------------------

/** Checked in order; the first present wins. */
const FLAT_LOG_NAMES = ['agent/claude-code.txt', 'agent/codex.txt', 'agent/oracle.txt'];
const ANY_FLAT_LOG_RE = /^agent\/[^/]+\.txt$/;
const SESSION_TRANSCRIPT_RE = /^agent\/sessions\/.+\.jsonl$/;

/**
 * `agent/` is missing ENTIRELY for `nop` trials and for trials that crashed before the
 * agent ran; `oracle` trials carry only `agent/oracle.txt` (sometimes 0 bytes). So every
 * field here is derived from the entry list, never assumed.
 *
 * `sessionPaths` is the session TRANSCRIPTS only — the `.jsonl` files — not the
 * `.lock` / `.claude.json` / `backups/` bookkeeping that shares the `sessions/` tree.
 */
function findAgentArtifacts(rests: readonly string[], toPath: (rest: string) => string) {
  const present = new Set(rests);
  const flatLog =
    FLAT_LOG_NAMES.find((name) => present.has(name)) ??
    rests.find((rest) => ANY_FLAT_LOG_RE.test(rest)) ??
    null;

  return {
    hasAgentDir: rests.some((rest) => rest.startsWith('agent/')),
    trajectoryPath: present.has('agent/trajectory.json') ? toPath('agent/trajectory.json') : null,
    flatLogPath: flatLog === null ? null : toPath(flatLog),
    sessionPaths: rests.filter((rest) => SESSION_TRANSCRIPT_RE.test(rest)).map(toPath).sort(),
  };
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

/** The fallback for a trial we could not read at all. Never throws away the archive. */
function minimalTrial(root: string, phase: TrialPhase, dir: TrialDirId): Trial {
  const { slug, index } = splitAgentSlug(dir);
  return {
    dirId: dir,
    phase,
    agentSlug: slug,
    index,
    basePath: trialBasePath(root, phase, dir),
    harnessTrialName: null,
    taskName: null,
    agentName: null,
    agentVersion: null,
    modelName: null,
    status: 'unknown',
    reward: null,
    exception: null,
    phases: PHASE_ORDER.map((name) => ({ name, ...UNREACHED_PHASE })),
    startedAt: null,
    finishedAt: null,
    wallDurationMs: null,
    usage: null,
    verifier: null,
    hasAgentDir: false,
    trajectoryPath: null,
    trajectoryBytes: null,
    flatLogPath: null,
    sessionPaths: [],
    trialLogPath: null,
    analysis: null,
  };
}

async function buildTrial(
  archive: ArchiveLike,
  root: string,
  phase: TrialPhase,
  dir: TrialDirId,
  rests: readonly string[],
  analysis: ReadonlyMap<TrialDirId, TrialAnalysis>,
): Promise<Trial> {
  const basePath = trialBasePath(root, phase, dir);
  const toPath = (rest: string) => trialPath(root, phase, dir, rest);
  const hasExceptionTxt = rests.includes('exception.txt');
  const exceptionTxtPath = hasExceptionTxt ? toPath('exception.txt') : null;

  const [resultRaw, verifier, exceptionText] = await Promise.all([
    archive.jsonOrNull<unknown>(toPath('result.json')),
    loadVerifierReport(archive, basePath),
    exceptionTxtPath === null ? Promise.resolve(null) : archive.textOrNull(exceptionTxtPath),
  ]);

  const result = isRecord(resultRaw) ? resultRaw : {};
  const agentInfo = isRecord(result.agent_info) ? result.agent_info : {};
  const modelInfo = isRecord(agentInfo.model_info) ? agentInfo.model_info : {};

  const verifierResult = isRecord(result.verifier_result) ? result.verifier_result : null;
  const hasVerifierResult = verifierResult !== null && Object.keys(verifierResult).length > 0;
  const rewards = isRecord(verifierResult?.rewards) ? verifierResult.rewards : {};
  const resultReward = numOrNull(rewards.reward);

  const exception = buildException(result.exception_info, exceptionTxtPath, exceptionText);
  const startedAt = parseTimestamp(result.started_at);
  const finishedAt = parseTimestamp(result.finished_at);
  const agent = findAgentArtifacts(rests, toPath);
  const { slug, index } = splitAgentSlug(dir);

  return {
    dirId: dir,
    phase,
    agentSlug: slug,
    index,
    basePath,

    harnessTrialName: strOrNull(result.trial_name) as HarnessTrialName | null,
    taskName: strOrNull(result.task_name),
    agentName: strOrNull(agentInfo.name),
    agentVersion: strOrNull(agentInfo.version),
    modelName: strOrNull(modelInfo.name),

    // Status comes from `verifier_result` alone; the exception rides alongside it.
    status: deriveTrialStatus(hasVerifierResult, resultReward, exception !== null),
    // `verifier/` is the fallback so a trial whose result.json lost its verifier_result
    // still shows the reward the verifier actually wrote.
    reward: resultReward ?? verifier?.reward ?? verifier?.rewardTxt ?? null,
    exception,

    phases: buildPhases(result),
    startedAt,
    finishedAt,
    wallDurationMs: spanMs(startedAt, finishedAt),

    usage: buildUsage(result.agent_result),
    verifier,

    hasAgentDir: agent.hasAgentDir,
    trajectoryPath: agent.trajectoryPath,
    trajectoryBytes:
      agent.trajectoryPath === null
        ? null
        : (archive.entry(agent.trajectoryPath)?.uncompressedSize ?? null),
    flatLogPath: agent.flatLogPath,
    sessionPaths: agent.sessionPaths,
    trialLogPath: rests.includes('trial.log') ? toPath('trial.log') : null,

    analysis: analysis.get(dir) ?? null,
  };
}

/**
 * Build every trial under `trialRoot`, concurrently.
 *
 * A single malformed trial must not sink the archive, so each load is isolated: a throw
 * yields a minimal `status: 'unknown'` trial that still occupies its slot in the list.
 */
export async function buildTrials(
  archive: ArchiveLike,
  trialRoot: string,
  analysis: ReadonlyMap<TrialDirId, TrialAnalysis>,
): Promise<readonly Trial[]> {
  const names = archive.names();
  const dirs = listTrialDirs(names, trialRoot);

  // One pass over the entry list to bucket each trial's files, instead of re-scanning
  // every name once per trial. Bucketing goes through parseTrialPath so the root/phase
  // split stays in exactly one place.
  const restsByKey = new Map<string, string[]>();
  for (const name of names) {
    const parsed = parseTrialPath(name);
    if (parsed === null || parsed.root !== trialRoot) continue;

    const key = `${parsed.phase}/${parsed.dir}`;
    const bucket = restsByKey.get(key);
    if (bucket === undefined) restsByKey.set(key, [parsed.rest]);
    else bucket.push(parsed.rest);
  }

  return Promise.all(
    dirs.map(async ({ phase, dir }) => {
      try {
        const rests = restsByKey.get(`${phase}/${dir}`) ?? [];
        return await buildTrial(archive, trialRoot, phase, dir, rests, analysis);
      } catch {
        return minimalTrial(trialRoot, phase, dir);
      }
    }),
  );
}
