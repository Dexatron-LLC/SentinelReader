/**
 * Path handling for trial trees.
 *
 * The single reason this module exists: the SAME trial tree appears at two different
 * depths depending on which pipeline produced the archive —
 *
 *     solve/claude-opus-4-8_7/result.json
 *     difficulty_screen/logs/solve/claude-opus-4-8_7/result.json
 *
 * so nothing anywhere else may construct a trial path by hand. Derive the root once
 * with {@link deriveTrialRoot}, then build every path through {@link trialPath}.
 */

import type { AgentSlug, TrialDirId, TrialPhase } from './types';

/**
 * Matches any path containing a trial segment.
 *
 * `root` is non-greedy so it captures the shortest prefix, and the alternation is
 * anchored by the following `/` so a directory merely NAMED "solve" deeper in the tree
 * cannot masquerade as the phase segment.
 */
export const TRIAL_RE =
  /^(?<root>.*?)(?<phase>solve|validation)\/(?<dir>[^/]+)\/(?<rest>.*)$/;

const PHASES: readonly TrialPhase[] = ['solve', 'validation'];

/**
 * The shortest prefix P such that `P + 'solve/'` or `P + 'validation/'` appears in the
 * archive. Returns `''` for flat archives and `'difficulty_screen/logs/'` for nested
 * ones. Returns `''` when the archive has no trials at all (judge-only archives).
 *
 * Shortest wins so that an archive containing both a flat and a nested tree resolves to
 * the outermost one rather than whichever happened to be listed first.
 */
export function deriveTrialRoot(names: readonly string[]): string {
  let shortest: string | null = null;

  for (const name of names) {
    const match = TRIAL_RE.exec(name);
    if (!match?.groups) continue;

    const root = match.groups.root;
    // A root must be empty or a clean directory prefix.
    if (root !== '' && !root.endsWith('/')) continue;

    if (shortest === null || root.length < shortest.length) {
      shortest = root;
      if (root === '') break; // Cannot do better than the archive root.
    }
  }

  return shortest ?? '';
}

/** Build a path inside a trial directory. The only sanctioned way to address one. */
export function trialPath(
  root: string,
  phase: TrialPhase,
  dir: TrialDirId,
  rest: string,
): string {
  return `${root}${phase}/${dir}/${rest}`;
}

/** The trial directory itself, trailing-slashed. */
export function trialBasePath(root: string, phase: TrialPhase, dir: TrialDirId): string {
  return `${root}${phase}/${dir}/`;
}

export interface ParsedTrialPath {
  root: string;
  phase: TrialPhase;
  dir: TrialDirId;
  rest: string;
}

/** Parse an archive entry name into its trial coordinates, or `null` if it isn't one. */
export function parseTrialPath(name: string): ParsedTrialPath | null {
  const match = TRIAL_RE.exec(name);
  if (!match?.groups) return null;

  const { root, phase, dir, rest } = match.groups;
  if (root !== '' && !root.endsWith('/')) return null;

  return {
    root,
    phase: phase as TrialPhase,
    dir: dir as TrialDirId,
    rest,
  };
}

/**
 * Split a trial directory name into its agent slug and 1-based index.
 *
 * Split on the LAST underscore — the slug itself contains hyphens and digits
 * (`claude-opus-4-8_7`, `codex-gpt-5-5_1`), so splitting on the first underscore
 * mangles it.
 *
 * A name with no trailing `_<digits>` yields the whole name as the slug and index 0,
 * so an unrecognized naming scheme still groups sensibly instead of throwing.
 */
export function splitAgentSlug(dir: string): { slug: AgentSlug; index: number } {
  const underscore = dir.lastIndexOf('_');
  if (underscore > 0) {
    const tail = dir.slice(underscore + 1);
    if (/^\d+$/.test(tail)) {
      return {
        slug: dir.slice(0, underscore) as AgentSlug,
        index: Number.parseInt(tail, 10),
      };
    }
  }
  return { slug: dir as AgentSlug, index: 0 };
}

/**
 * Every distinct trial directory in the archive, in a stable order
 * (solve before validation, then by slug, then by index).
 */
export function listTrialDirs(
  names: readonly string[],
  root: string,
): readonly { phase: TrialPhase; dir: TrialDirId }[] {
  const seen = new Set<string>();
  const out: { phase: TrialPhase; dir: TrialDirId }[] = [];

  for (const name of names) {
    const parsed = parseTrialPath(name);
    if (!parsed || parsed.root !== root) continue;

    const key = `${parsed.phase}/${parsed.dir}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ phase: parsed.phase, dir: parsed.dir });
  }

  return out.sort((a, b) => {
    const phaseDelta = PHASES.indexOf(a.phase) - PHASES.indexOf(b.phase);
    if (phaseDelta !== 0) return phaseDelta;

    const left = splitAgentSlug(a.dir);
    const right = splitAgentSlug(b.dir);
    if (left.slug !== right.slug) return left.slug.localeCompare(right.slug);
    return left.index - right.index;
  });
}

/** Does the archive contain any trial directory for this phase under `root`? */
export function hasPhase(
  names: readonly string[],
  root: string,
  phase: TrialPhase,
): boolean {
  const prefix = `${root}${phase}/`;
  return names.some((name) => name.startsWith(prefix));
}
