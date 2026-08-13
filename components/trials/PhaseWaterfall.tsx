'use client';

import type { CSSProperties } from 'react';

import { ABSENT, formatDuration, formatTimestamp, humanizeSlug } from '../../lib/ui/format';
import { toneFill, toneText } from '../../lib/ui/verdict';
import { SectionLabel } from '../ui/primitives';
import type { PhaseName, PhaseSpan } from '../../lib/domain/types';

/**
 * The four harness phases as one timeline, always on the same four-column grid.
 *
 * WHY a `reached: false` phase is drawn as an outlined, hatched placeholder rather than
 * a zero-width bar: the two states mean completely different things and the corpus
 * contains both. `nop`'s `agent_setup` legitimately spans 38 microseconds — a real,
 * measured, essentially instant phase — while a trial that died in `environment_setup`
 * has three phases the harness never even started. Rendering the latter as a hairline
 * bar would read as "ran, took no time", which is false; omitting it would slide the
 * remaining bars leftwards and make a crashed trial look like a fast successful one.
 *
 * It is also deliberately NOT styled as an error. A crashed trial stopping after
 * `environment_setup` is the expected shape of that crash; the failure is reported by
 * the trial's status, not by colouring three absent phases red.
 */
export function PhaseWaterfall({ phases }: { phases: readonly PhaseSpan[] }) {
  const total = phases.reduce(
    (sum, phase) => sum + (phase.reached ? (phase.durationMs ?? 0) : 0),
    0,
  );
  const reachedCount = phases.filter((phase) => phase.reached).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <SectionLabel>Phases</SectionLabel>
        <p className="text-xs text-faint">
          {reachedCount} of {phases.length} reached
          {total > 0 ? ` · ${formatDuration(total)} accounted for` : ''}
        </p>
      </div>

      {/*
       * Stacked at narrow widths (each phase is a full-width row, legible at 380px) and
       * a proportional strip from `sm` up, where `--share` drives flex-grow. Unreached
       * phases never grow: they keep a fixed, deliberately small footprint so they read
       * as gaps in the timeline rather than as time that elapsed.
       *
       * Reached phases carry a min-width floor. Real runs are wildly lopsided — an
       * environment setup of 1m48s next to a 1s verifier — and pure proportionality
       * crushes the short phases until their labels collide into unreadable stubs
       * ("A. A. Verifier"). The floor costs a little accuracy in the bar lengths and
       * buys back the labels, which is the right trade for a reading tool.
       */}
      <ul className="flex flex-col gap-2 sm:flex-row sm:items-stretch sm:gap-1.5">
        {phases.map((phase, index) => (
          <li
            key={`${phase.name}-${index}`}
            style={{ '--share': shareOf(phase, total) } as CSSProperties}
            className={
              phase.reached
                ? 'min-w-0 sm:min-w-[5.5rem] sm:basis-0 sm:grow-[var(--share)]'
                : 'min-w-0 sm:w-24 sm:shrink-0 sm:grow-0 sm:basis-auto'
            }
          >
            {phase.reached ? <ReachedPhase phase={phase} /> : <UnreachedPhase phase={phase} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReachedPhase({ phase }: { phase: PhaseSpan }) {
  return (
    <div className="min-w-0">
      <div
        className={`h-2 w-full rounded-full ${toneFill('info')}`}
        title={rangeTitle(phase)}
        aria-hidden="true"
      />
      <p className="mt-1.5 truncate text-xs font-medium text-foreground" title={phaseLabel(phase.name)}>
        {phaseLabel(phase.name)}
      </p>
      <p className="tnum text-xs text-muted">{formatDuration(phase.durationMs)}</p>
    </div>
  );
}

/**
 * The absent state. Hatching comes from a gradient over `currentColor`, so it inherits
 * the neutral token colour instead of hardcoding one.
 */
function UnreachedPhase({ phase }: { phase: PhaseSpan }) {
  return (
    <div className="min-w-0">
      <div
        aria-hidden="true"
        style={{
          backgroundImage:
            'repeating-linear-gradient(135deg, currentColor 0 2px, transparent 2px 6px)',
        }}
        className={`h-2 w-full rounded-full border border-dashed border-border-strong opacity-40 ${toneText('neutral')}`}
      />
      <p className="mt-1.5 truncate text-xs font-medium text-faint" title={phaseLabel(phase.name)}>
        {phaseLabel(phase.name)}
      </p>
      <p className="text-xs text-faint">not reached</p>
    </div>
  );
}

/**
 * Share of the total wall time, floored so a real-but-instant phase still has a bar you
 * can see. `null` duration on a reached phase means the timestamps were unusable, not
 * that it took no time, so it gets the floor too.
 */
function shareOf(phase: PhaseSpan, total: number): number {
  if (!phase.reached) return 0;
  if (total <= 0 || phase.durationMs == null) return 1;
  return Math.max(1, Math.round((phase.durationMs / total) * 100));
}

function rangeTitle(phase: PhaseSpan): string {
  if (phase.startedAt === null && phase.finishedAt === null) return ABSENT;
  return `${formatTimestamp(phase.startedAt)} → ${formatTimestamp(phase.finishedAt)}`;
}

const PHASE_LABELS: Readonly<Record<string, string>> = {
  environment_setup: 'Environment setup',
  agent_setup: 'Agent setup',
  agent_execution: 'Agent execution',
  verifier: 'Verifier',
};

function phaseLabel(name: PhaseName): string {
  return PHASE_LABELS[name] ?? humanizeSlug(name);
}
