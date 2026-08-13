/**
 * The single orchestration entry point: an archive in, a normalized {@link Artifact}
 * out.
 *
 * Everything the UI needs is assembled here, and NOTHING under `agent/**` is read —
 * that subtree is 89–98% of an archive's bytes, so touching it would defeat the whole
 * lazy-read design. Trajectories are opened on demand, per trial, by the M2 viewer.
 *
 * Measured working set for the heaviest archive in the corpus: ~3.2 MB across ~130
 * entries.
 */

import { detectFamily } from './family';
import { loadAnalysis } from './analysis';
import { buildTriage } from './triage';
import { buildTrials } from './trials';
import { reconcile } from './reconcile';
import {
  isGateSummary,
  locateSummaries,
  parseGateSummary,
  parseScreenSummary,
} from './summary';
import { parseJudgeReport } from './judge';
import { JUDGE_PATH } from './family';
import type {
  Artifact,
  Diagnostic,
  GateSummary,
  JudgeReport,
  ScreenSummary,
  Trial,
  TrialDirId,
  HarnessTrialName,
} from './types';

/**
 * The slice of `ArtifactArchive` this layer needs.
 *
 * Declared structurally rather than imported so the domain layer stays independent of
 * the zip implementation — and so it can be exercised with a plain object in tests.
 */
export interface ArchiveLike {
  readonly fileName: string;
  readonly fileSize: number;
  names(): readonly string[];
  has(path: string): boolean;
  entry(path: string): { uncompressedSize: number } | undefined;
  textOrNull(path: string): Promise<string | null>;
  jsonOrNull<T>(path: string): Promise<T | null>;
}

export async function buildArtifact(archive: ArchiveLike): Promise<Artifact> {
  const names = archive.names();
  const diagnostics: Diagnostic[] = [];

  const { family, capabilities, trialRoot } = detectFamily(names);
  if (family === 'unknown') {
    diagnostics.push({
      severity: 'warn',
      code: 'family.unrecognized',
      message:
        'This archive does not match any known layout. Everything below was read on a ' +
        'best-effort basis — use the Files view to inspect it directly.',
      detail: { entryCount: names.length },
    });
  }

  const locations = locateSummaries(names, trialRoot);

  // Read the small, always-safe files concurrently.
  const [gate, screen, judge, analysis, summaryTexts] = await Promise.all([
    loadGate(archive, locations.gatePath, diagnostics),
    loadScreen(archive, locations.screenPath, diagnostics),
    loadJudge(archive, diagnostics),
    loadAnalysis(archive).catch((error: unknown) => {
      diagnostics.push(readFailure('analyze-output.json', error));
      return new Map<TrialDirId, never>();
    }),
    loadSummaryTexts(archive, locations.candidates),
  ]);

  const trials = await buildTrials(archive, trialRoot, analysis).catch(
    (error: unknown) => {
      diagnostics.push(readFailure('trial files', error));
      return [] as readonly Trial[];
    },
  );

  diagnostics.push(
    ...reconcile({
      gate,
      screen,
      judge,
      trials,
      summaryCandidates: locations.candidates,
      summaryTexts,
    }),
  );

  const triage = buildTriage({ gate, screen, judge, trials, diagnostics });

  return {
    fileName: archive.fileName,
    fileSize: archive.fileSize,
    family,
    // Correct the name-list guesses with what the files actually turned out to contain.
    capabilities: {
      ...capabilities,
      hasGateSummary: gate !== null,
      hasScreenSummary: screen !== null,
      hasJudge: judge !== null,
      hasAnalysis: analysis.size > 0,
    },
    trialRoot,
    gate,
    screen,
    judge,
    triage,
    trials,
    trialsByDirId: indexByDirId(trials),
    trialsByHarnessName: indexByHarnessName(trials),
    diagnostics,
    builtAt: new Date(),
  };
}

// ---------------------------------------------------------------------------
// Loaders — each degrades to `null` plus a diagnostic rather than throwing, so one
// malformed file cannot make the whole archive unreadable.
// ---------------------------------------------------------------------------

async function loadGate(
  archive: ArchiveLike,
  path: string | null,
  diagnostics: Diagnostic[],
): Promise<GateSummary | null> {
  if (!path) return null;
  try {
    const raw = await archive.jsonOrNull<unknown>(path);
    // Only a v2 payload is a gate summary; a v1 file at this path is not an error.
    if (!raw || !isGateSummary(raw)) return null;
    return parseGateSummary(raw, path);
  } catch (error: unknown) {
    diagnostics.push(readFailure(path, error));
    return null;
  }
}

async function loadScreen(
  archive: ArchiveLike,
  path: string | null,
  diagnostics: Diagnostic[],
): Promise<ScreenSummary | null> {
  if (!path) return null;
  try {
    const raw = await archive.jsonOrNull<unknown>(path);
    if (!raw) return null;
    // Works for both schema versions: a v2 payload carries the v1 keys inline, and
    // parseScreenSummary returns null when its `agents` map is empty.
    return parseScreenSummary(raw, path);
  } catch (error: unknown) {
    diagnostics.push(readFailure(path, error));
    return null;
  }
}

async function loadJudge(
  archive: ArchiveLike,
  diagnostics: Diagnostic[],
): Promise<JudgeReport | null> {
  if (!archive.has(JUDGE_PATH)) return null;
  try {
    const raw = await archive.jsonOrNull<unknown>(JUDGE_PATH);
    return raw ? parseJudgeReport(raw) : null;
  } catch (error: unknown) {
    diagnostics.push(readFailure(JUDGE_PATH, error));
    return null;
  }
}

/**
 * Raw text of every summary candidate, so {@link reconcile} can compare them byte for
 * byte. They are ~120 KB each at worst and the archive caches anything under 256 KB,
 * so this costs nothing the summary parse has not already paid.
 */
async function loadSummaryTexts(
  archive: ArchiveLike,
  candidates: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const texts = new Map<string, string>();
  if (candidates.length < 2) return texts;

  await Promise.all(
    candidates.map(async (path) => {
      try {
        const text = await archive.textOrNull(path);
        if (text !== null) texts.set(path, text);
      } catch {
        // A summary we cannot read is already reported by its own loader.
      }
    }),
  );

  return texts;
}

function readFailure(what: string, error: unknown): Diagnostic {
  return {
    severity: 'warn',
    code: 'read.failed',
    message: `Could not read ${what}: ${error instanceof Error ? error.message : String(error)}`,
    detail: what,
  };
}

// ---------------------------------------------------------------------------
// Indexes
// ---------------------------------------------------------------------------

function indexByDirId(trials: readonly Trial[]): ReadonlyMap<TrialDirId, Trial> {
  const map = new Map<TrialDirId, Trial>();
  for (const trial of trials) map.set(trial.dirId, trial);
  return map;
}

/**
 * The harness name joins to nothing on its own, but a reader who finds `task__XrpsB3Q`
 * in a log needs a way back to the directory it belongs to.
 */
function indexByHarnessName(
  trials: readonly Trial[],
): ReadonlyMap<HarnessTrialName, TrialDirId> {
  const map = new Map<HarnessTrialName, TrialDirId>();
  for (const trial of trials) {
    if (trial.harnessTrialName) map.set(trial.harnessTrialName, trial.dirId);
  }
  return map;
}
