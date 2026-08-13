/**
 * Citation extraction from judge justifications.
 *
 * Judges cite their evidence inline as `[path/to/file.ext:12]` or
 * `[path/to/file.ext:12-34]`. Those references are the ONLY record of what the panel
 * actually looked at in judge-only archives, where the reviewed files are not present
 * in the zip at all — so lifting them out is what makes `JudgeReport.reviewedFiles`
 * possible.
 *
 * Parse the CLEAN `justification` strings only. The pre-rendered `formatted_report` is
 * hard-wrapped at 80 columns THROUGH citations (`[tests/tests.\npatch:9292-9310]`), so
 * running this over it would mint garbage files. The regex forbids newlines inside a
 * reference precisely so a wrapped one fails to match instead of matching wrongly.
 */

import type { Citation } from '../domain/types';

/**
 * `[file:start]`, `[file:start-end]`, and the observed multi-range tail
 * `[tests/config.json:5-8,131-136]` (whose first range is what we keep).
 *
 * Two deliberate restrictions, both load-bearing:
 *
 *   - `[^\]\n\s:]+` for the file: no newline (wrapped-report guard, above) and no
 *     whitespace, so prose like `[see instruction.md:9]` cannot be mistaken for a
 *     reference.
 *   - The `:digits` is REQUIRED. Justifications contain non-citation brackets —
 *     `[{{version}}]` and `[a-zA-Z0-9]` are both in the corpus — and requiring a line
 *     number is what separates a reference from a template placeholder or a character
 *     class. The cost is that a bare `[instruction.md]` is not collected; in practice
 *     every real file is also cited with line numbers somewhere in the same report.
 */
const CITATION_RE =
  /\[([^\]\n\s:]+):(\d+)(?:-(\d+))?(?:\s*,\s*\d+(?:-\d+)?)*\]/g;

/**
 * Every citation in `text`, deduplicated by `raw` with first-occurrence order
 * preserved. Malformed forms simply do not match; nothing throws.
 */
export function parseCitations(text: string): readonly Citation[] {
  if (typeof text !== 'string' || text.length === 0) return [];

  const out: Citation[] = [];
  const seen = new Set<string>();

  // Fresh lastIndex per call — CITATION_RE is a module-level /g regex.
  CITATION_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = CITATION_RE.exec(text)) !== null) {
    const raw = match[0];
    if (seen.has(raw)) continue;
    seen.add(raw);

    const start = Number.parseInt(match[2], 10);
    const endText = match[3];
    const end = endText === undefined ? null : Number.parseInt(endText, 10);

    out.push({
      raw,
      file: match[1],
      lineStart: Number.isFinite(start) ? start : null,
      // A single-line reference reports `null`, never a repeat of `lineStart`, so
      // "one line" stays distinguishable from "a range that happens to be one line".
      lineEnd: end !== null && Number.isFinite(end) ? end : null,
    });
  }

  return out;
}

/** Display form: `tests/tests.patch:9292-9310`, `instruction.md:9`, or bare `task.toml`. */
export function citationLabel(c: Citation): string {
  if (c.lineStart === null) return c.file;
  if (c.lineEnd === null) return `${c.file}:${c.lineStart}`;
  return `${c.file}:${c.lineStart}-${c.lineEnd}`;
}
