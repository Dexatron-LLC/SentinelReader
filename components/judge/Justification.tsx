'use client';

/**
 * A judge's prose for one axis, with its `[file:12-34]` citations picked out.
 *
 * Citations are rendered as monospace chips, deliberately NOT as links: in judge-only
 * archives the cited files are not in the zip at all, so there is nothing to navigate
 * to. A link that goes nowhere is worse than plain text that reads as a reference.
 */

import type { ReactNode } from 'react';

import { citationLabel, parseCitations } from '../../lib/ui/citations';
import type { Citation } from '../../lib/domain/types';

export function Justification({
  text,
  citations,
}: {
  text: string;
  citations: readonly Citation[];
}) {
  if (text.length === 0) {
    return <p className="text-sm text-faint">No justification recorded.</p>;
  }

  // The normalized model already carries the parsed citations, so re-parsing is only a
  // fallback for callers that hand us bare prose.
  const refs = citations.length > 0 ? citations : parseCitations(text);

  return (
    // ~14px with relaxed leading and a ~70ch measure: this is the typographic register
    // of the app, not the dense/tabular one. `whitespace-pre-wrap` keeps the judge's own
    // paragraph breaks without imposing the report's destructive 80-column wrapping.
    <p className="max-w-[70ch] whitespace-pre-wrap text-sm leading-relaxed text-muted break-path">
      {renderWithCitations(text, refs)}
    </p>
  );
}

function renderWithCitations(text: string, refs: readonly Citation[]): ReactNode {
  if (refs.length === 0) return text;

  const byRaw = new Map<string, Citation>();
  for (const c of refs) byRaw.set(c.raw, c);

  // Longest raw first, so a citation that is a prefix of another cannot claim the match.
  const alternation = Array.from(byRaw.keys())
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|');
  if (alternation.length === 0) return text;

  // The capture group makes `split` keep the separators, so every occurrence of a raw
  // is preserved — including a citation that appears more than once in the same prose.
  const parts = text.split(new RegExp(`(${alternation})`, 'g'));

  return parts.map((part, i) => {
    const citation = byRaw.get(part);
    if (citation === undefined) return part;
    return (
      <span
        key={`${part}-${i}`}
        title={`${citationLabel(citation)} — referenced by the judge; the file itself is not in this archive`}
        className="mx-0.5 inline-block rounded bg-surface-sunken px-1 font-mono text-[0.8125rem] text-foreground break-path"
      >
        {part}
      </span>
    );
  });
}

/** Raw citations contain `[`, `]`, `.`, `-` and `,` — all regex-significant. */
function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
