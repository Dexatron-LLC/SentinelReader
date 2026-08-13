'use client';

/**
 * Shared visual primitives.
 *
 * The app runs two registers deliberately: dense and scannable for tables and matrices,
 * generous and typographic for the verdict and the judge's prose. These primitives are
 * where that split is expressed, so individual views do not each invent their own.
 */

import type { ReactNode } from 'react';

import { toneClasses, type Tone } from '../../lib/ui/verdict';

// ---------------------------------------------------------------------------
// Badges and chips
// ---------------------------------------------------------------------------

export function Badge({
  tone = 'neutral',
  glyph,
  children,
  title,
  className = '',
}: {
  tone?: Tone;
  glyph?: string;
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${toneClasses(tone)} ${className}`}
    >
      {glyph ? <span aria-hidden="true">{glyph}</span> : null}
      {children}
    </span>
  );
}

/** Monospace key/value chip for dense metadata rows. */
export function MetaChip({ label, value }: { label: string; value: ReactNode }) {
  return (
    <span className="inline-flex items-baseline gap-1.5 text-xs">
      <span className="text-faint">{label}</span>
      <span className="font-mono text-muted tnum">{value}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Containers
// ---------------------------------------------------------------------------

export function Panel({
  title,
  description,
  actions,
  children,
  className = '',
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-lg border border-border-subtle bg-surface ${className}`}
    >
      {(title || actions) && (
        <header className="flex items-start justify-between gap-4 border-b border-border-subtle px-4 py-3">
          <div className="min-w-0">
            {title ? (
              <h2 className="text-sm font-semibold text-foreground">{title}</h2>
            ) : null}
            {description ? (
              <p className="mt-0.5 text-xs text-muted">{description}</p>
            ) : null}
          </div>
          {actions ? <div className="shrink-0">{actions}</div> : null}
        </header>
      )}
      {children}
    </section>
  );
}

/**
 * The "this did not happen" state.
 *
 * Every view needs one, because half the corpus is missing half the data by design —
 * a judge-only archive has no trials, a validation stub has no summary. Saying so
 * plainly is the difference between an app that looks broken and one that is honest.
 */
export function EmptyState({
  title,
  detail,
  children,
}: {
  title: string;
  detail?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      <p className="text-sm font-medium text-muted">{title}</p>
      {detail ? <p className="max-w-md text-xs text-faint">{detail}</p> : null}
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/**
 * Pre-wrapped harness text — tracebacks, the judge's ASCII report, pytest output.
 *
 * These are hard-wrapped at a fixed column width upstream, so they scroll horizontally
 * rather than reflowing; wrapping them destroys the alignment they were built with.
 */
export function PreformattedText({
  text,
  maxHeight = '32rem',
  className = '',
}: {
  text: string;
  maxHeight?: string;
  className?: string;
}) {
  return (
    <pre
      style={{ maxHeight }}
      className={`preserve-wrap overflow-auto rounded-md bg-surface-sunken p-3 font-mono text-xs leading-relaxed text-muted ${className}`}
    >
      {text}
    </pre>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <h3 className="text-xs font-semibold uppercase tracking-wide text-faint">
      {children}
    </h3>
  );
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export function DenseTable({
  head,
  children,
}: {
  head: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[42rem] border-collapse text-left text-xs">
        <thead className="text-faint">{head}</thead>
        <tbody className="divide-y divide-border-subtle">{children}</tbody>
      </table>
    </div>
  );
}

export function Th({
  children,
  align = 'left',
  className = '',
}: {
  children: ReactNode;
  align?: 'left' | 'right';
  className?: string;
}) {
  return (
    <th
      scope="col"
      className={`whitespace-nowrap border-b border-border-subtle px-3 py-2 font-medium ${
        align === 'right' ? 'text-right' : 'text-left'
      } ${className}`}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  align = 'left',
  mono = false,
  className = '',
}: {
  children: ReactNode;
  align?: 'left' | 'right';
  mono?: boolean;
  className?: string;
}) {
  return (
    <td
      className={`px-3 py-2 align-top ${align === 'right' ? 'text-right' : 'text-left'} ${
        mono ? 'font-mono tnum' : ''
      } ${className}`}
    >
      {children}
    </td>
  );
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

export function Button({
  onClick,
  children,
  variant = 'ghost',
  title,
  disabled,
}: {
  onClick: () => void;
  children: ReactNode;
  variant?: 'ghost' | 'solid';
  title?: string;
  disabled?: boolean;
}) {
  const base =
    'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed';
  const styles =
    variant === 'solid'
      ? 'bg-accent text-white hover:opacity-90 dark:text-zinc-950'
      : 'border border-border-subtle text-muted hover:bg-surface-sunken hover:text-foreground';

  return (
    <button type="button" onClick={onClick} title={title} disabled={disabled} className={`${base} ${styles}`}>
      {children}
    </button>
  );
}

export function Toggle({
  pressed,
  onChange,
  children,
}: {
  pressed: boolean;
  onChange: (next: boolean) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={() => onChange(!pressed)}
      className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
        pressed
          ? 'border-accent/40 bg-accent/10 text-accent'
          : 'border-border-subtle text-muted hover:bg-surface-sunken hover:text-foreground'
      }`}
    >
      {children}
    </button>
  );
}
