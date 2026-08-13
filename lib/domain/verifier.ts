/**
 * `verifier/` normalization — one {@link VerifierReport} from up to five files:
 *
 *   verifier/report.json      the structured result (counts, required/missing tests)
 *   verifier/output.json      `{ tests: [...] }` — ALWAYS an object wrapping the array
 *   verifier/reward.txt       an integer with a trailing newline, e.g. `"0\n"`
 *   verifier/test-stdout.txt  raw runner output
 *   verifier/test-stderr.txt  raw runner errors — frequently 0 bytes, which is a real
 *                             measurement ("ran, said nothing"), NOT "did not run"
 *
 * Every one of them is optional. A trial whose harness crashed before verification has
 * no `verifier/` directory at all → this module returns `null`. A trial that has the
 * directory but a truncated `report.json` still yields a usable report, with counts
 * recovered from `output.json`. Degrade, never bail: an unreadable verifier is worth
 * showing as "partially readable", and throwing here would sink the whole archive.
 *
 * Browser-only — no Node imports. All I/O goes through the injected {@link ArchiveLike}.
 */

import type { VerifierReport, VerifierTest } from './types';

// ---------------------------------------------------------------------------
// Archive access
// ---------------------------------------------------------------------------

/**
 * The slice of `ArtifactArchive` (`lib/zip/archive.ts`) the domain layer needs.
 *
 * Declared structurally here rather than imported so that `lib/domain` never depends on
 * `lib/zip`. The concrete class satisfies this by shape; nothing has to implement it.
 */
export interface ArchiveLike {
  names(): readonly string[];
  has(path: string): boolean;
  entry(path: string): { uncompressedSize: number } | undefined;
  textOrNull(path: string): Promise<string | null>;
  jsonOrNull<T>(path: string): Promise<T | null>;
}

// ---------------------------------------------------------------------------
// Narrowing / coercion helpers
//
// Shared by analysis.ts and trials.ts — one coercion vocabulary across the three
// modules so "missing" is spelled the same way everywhere.
// ---------------------------------------------------------------------------

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Total: anything non-string becomes the fallback. Use when the field must exist. */
export function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

/** `''` -> `null`, non-string -> `null`. The harness writes `""` for "never set". */
export function strOrNull(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null;
}

/** Non-numbers (and NaN/Infinity) collapse to 0 rather than poisoning arithmetic. */
export function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** Tri-state: a real number, or `null` for "not measured" — never a stand-in `0`. */
export function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function bool(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/** Tri-state: only real booleans survive; anything else is "unknown", not `false`. */
export function boolOrNull(v: unknown): boolean | null {
  return typeof v === 'boolean' ? v : null;
}

/** Keeps only the string members, so one bad element cannot void the whole list. */
export function strArray(v: unknown): readonly string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

/** Naive ISO-8601 with no zone designator — `"2026-08-03T18:36:02.510438"`. */
const NAIVE_ISO_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/;

/**
 * Tolerant timestamp parse. Returns `null` for anything unreadable — an `Invalid Date`
 * must never escape the domain layer and reach a formatter.
 *
 * The corpus mixes formats: phase boundaries carry a `Z`, while
 * `exception_info.occurred_at` is naive. A naive string is stamped `Z` because the
 * harness runs in UTC; without that, the JS engine reads it as the VIEWER's local time
 * and shifts every exception by their offset, silently reordering it against the phases
 * it belongs between.
 */
export function parseTimestamp(v: unknown): Date | null {
  if (typeof v !== 'string') return null;

  const text = v.trim();
  if (text === '') return null;

  const date = new Date(NAIVE_ISO_RE.test(text) ? `${text.replace(' ', 'T')}Z` : text);
  return Number.isNaN(date.getTime()) ? null : date;
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

const VERIFIER_DIR = 'verifier/';

const REPORT = 'report.json';
const OUTPUT = 'output.json';
const REWARD = 'reward.txt';
const STDOUT = 'test-stdout.txt';
const STDERR = 'test-stderr.txt';

/** Every verifier file this module knows how to read, relative to `verifier/`. */
const KNOWN_FILES = [REPORT, OUTPUT, REWARD, STDOUT, STDERR] as const;

/**
 * Does this trial have a `verifier/` directory at all?
 *
 * Checks the five known names first (a hash lookup each), then falls back to a prefix
 * scan so a directory holding only unrecognized files still reads as "verification ran".
 */
function hasVerifierDir(archive: ArchiveLike, dir: string): boolean {
  for (const file of KNOWN_FILES) {
    if (archive.has(dir + file)) return true;
  }
  return archive.names().some((name) => name.startsWith(dir));
}

// ---------------------------------------------------------------------------
// output.json
// ---------------------------------------------------------------------------

function parseTests(raw: unknown): readonly VerifierTest[] {
  // The canonical shape is `{ tests: [...] }`. The bare array is accepted only as a
  // cheap hedge — no archive in the corpus writes one.
  const list = Array.isArray(raw) ? raw : isRecord(raw) ? raw.tests : null;
  if (!Array.isArray(list)) return [];

  const out: VerifierTest[] = [];
  for (const item of list) {
    if (!isRecord(item)) continue;
    const name = str(item.name);
    out.push({
      name,
      rawName: str(item.raw_name, name),
      // Anything that is not literally PASSED is a failure — an unrecognized status
      // must never be optimistically rendered as green.
      status: item.status === 'PASSED' ? 'PASSED' : 'FAILED',
      source: str(item.source),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// reward.txt
// ---------------------------------------------------------------------------

function parseRewardTxt(text: string | null): number | null {
  if (text === null) return null;
  const parsed = Number.parseFloat(text.trim());
  return Number.isNaN(parsed) ? null : parsed;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Merge the `verifier/` files under `basePath` into one report.
 *
 * `basePath` must come from `trialBasePath()` — trailing-slashed, e.g.
 * `"difficulty_screen/logs/solve/codex-gpt-5-5_1/"`.
 *
 * Returns `null` when the trial has no `verifier/` directory, which is the archive's way
 * of saying verification never ran (harness crash, or a `nop`/`oracle` arm in an archive
 * whose environment setup failed).
 */
export async function loadVerifierReport(
  archive: ArchiveLike,
  basePath: string,
): Promise<VerifierReport | null> {
  const dir = basePath + VERIFIER_DIR;
  if (!hasVerifierDir(archive, dir)) return null;

  const [reportRaw, outputRaw, rewardText, stdout, stderr] = await Promise.all([
    archive.jsonOrNull<unknown>(dir + REPORT),
    archive.jsonOrNull<unknown>(dir + OUTPUT),
    archive.textOrNull(dir + REWARD),
    archive.textOrNull(dir + STDOUT),
    archive.textOrNull(dir + STDERR),
  ]);

  const report = isRecord(reportRaw) ? reportRaw : {};
  const tests = parseTests(outputRaw);
  const rewardTxt = parseRewardTxt(rewardText);

  // Degraded path: no report.json, so recover what the tests array can tell us. The
  // fallbacks are only consulted when the structured field is genuinely absent, so a
  // legitimate `0` in report.json is never overwritten by a derived count.
  const passedFromTests = tests.filter((t) => t.status === 'PASSED').length;
  const requiredTestsCount = numOrNull(report.required_tests_count) ?? tests.length;
  const passedTestsCount = numOrNull(report.passed_tests_count) ?? passedFromTests;
  const success =
    boolOrNull(report.success) ?? (tests.length > 0 && passedFromTests === tests.length);

  return {
    parserFramework: strOrNull(report.parser_framework),
    rawExitCode: numOrNull(report.raw_exit_code),
    success,
    infrastructureError: strOrNull(report.infrastructure_error),
    // reward.txt is the fallback ONLY when report.json is missing or rewardless; the two
    // are kept separately as well so a disagreement between them stays visible.
    reward: numOrNull(report.reward) ?? rewardTxt,
    requiredTestsCount,
    passedTestsCount,
    requiredTests: strArray(report.required_tests),
    passedRequiredTests: strArray(report.passed_required_tests),
    missingRequiredTests: strArray(report.missing_required_tests),
    unexpectedFailures: strArray(report.unexpected_failures),
    // Only some harness versions emit this key; absent must stay `null` ("this build
    // does not report it") rather than collapsing to `false` ("it reported no failure").
    unparsedProcessFailure: boolOrNull(report.unparsed_process_failure),
    tests,
    rewardTxt,
    // Pass the text through untouched: `""` means the file exists and is empty (a real
    // measurement), `null` means the file is absent. stderr is 0 bytes on most passes.
    stdout,
    stderr,
  };
}
