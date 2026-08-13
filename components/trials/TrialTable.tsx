'use client';

import { useMemo, useState } from 'react';

import { useViewState } from '../../hooks/useViewState';
import {
  ABSENT,
  formatCompactNumber,
  formatCost,
  formatDuration,
  formatExactNumber,
  pluralize,
} from '../../lib/ui/format';
import { referenceArmHint, trialStatusAppearance } from '../../lib/ui/verdict';
import { Badge, DenseTable, EmptyState, Panel, Td, Th } from '../ui/primitives';
import type { Artifact, Trial, TrialPhase, TrialStatus } from '../../lib/domain/types';

const COLUMN_COUNT = 10;

type SortKey =
  | 'dirId'
  | 'phase'
  | 'agent'
  | 'status'
  | 'reward'
  | 'duration'
  | 'cost'
  | 'outputTokens';

interface SortState {
  key: SortKey;
  ascending: boolean;
}

/** Worst-last, so the interesting rows sort to one end rather than alphabetically. */
const STATUS_ORDER: Readonly<Record<TrialStatus, number>> = {
  passed: 0,
  failed: 1,
  infra_error: 2,
  incomplete: 3,
  unknown: 4,
};

const PHASE_ORDER: Readonly<Record<TrialPhase, number>> = { solve: 0, validation: 1 };

/**
 * Every trial in the archive, as one dense register.
 *
 * WHY the status badge and the exception chip are separate columns rather than one
 * "outcome": status and exception are ORTHOGONAL in this corpus. A trial can be
 * `failed` — fully verified, reward 0.0, all four phases complete — and simultaneously
 * carry an `ApiRateLimitError`. Collapsing them into a single cell would force a choice
 * between two facts that are both true, and would hide every rate-limited-but-scored
 * trial behind an "infra error" label it does not deserve.
 */
export function TrialTable({ artifact }: { artifact: Artifact }) {
  const { q, navigate, openTrial } = useViewState();
  const [sort, setSort] = useState<SortState | null>(null);

  const filter = (q ?? '').trim().toLowerCase();

  const rows = useMemo(() => {
    const matched =
      filter === ''
        ? artifact.trials
        : artifact.trials.filter(
            (trial) =>
              trial.dirId.toLowerCase().includes(filter) ||
              trial.agentSlug.toLowerCase().includes(filter),
          );

    // No sort selected means the domain's own order — solve before validation, by slug,
    // by index — which is already the most useful default.
    if (sort === null) return matched;

    const direction = sort.ascending ? 1 : -1;
    return [...matched].sort((a, b) => compare(a, b, sort.key) * direction);
  }, [artifact.trials, filter, sort]);

  const groups = useMemo(
    () => [
      { phase: 'solve' as const, trials: rows.filter((trial) => trial.phase === 'solve') },
      {
        phase: 'validation' as const,
        trials: rows.filter((trial) => trial.phase === 'validation'),
      },
    ],
    [rows],
  );

  if (artifact.trials.length === 0) {
    return (
      <Panel title="Trials">
        <EmptyState
          title="This archive contains no trials"
          detail="No solve or validation trial directory was found. A judge-only archive legitimately has none — the Files view shows exactly what is present."
        />
      </Panel>
    );
  }

  return (
    <Panel
      title="Trials"
      description={`${pluralize(artifact.trials.length, 'trial')} across solve and validation. Click a row to open it.`}
      actions={
        <input
          type="search"
          value={q ?? ''}
          onChange={(event) => navigate({ q: event.target.value }, { replace: true })}
          placeholder="Filter by trial or agent"
          aria-label="Filter trials by directory id or agent slug"
          className="w-56 rounded-md border border-border-subtle bg-surface-sunken px-2.5 py-1.5 text-xs text-foreground placeholder:text-faint"
        />
      }
    >
      {rows.length === 0 ? (
        <EmptyState
          title="No trial matches this filter"
          detail={`Nothing in this archive's ${artifact.trials.length} trials matches “${q}”.`}
        />
      ) : (
        <DenseTable head={<HeadRow sort={sort} onSort={setSort} />}>
          {groups.map((group) =>
            group.trials.length === 0 ? null : (
              <GroupRows
                key={group.phase}
                phase={group.phase}
                trials={group.trials}
                onOpen={openTrial}
              />
            ),
          )}
        </DenseTable>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Head
// ---------------------------------------------------------------------------

function HeadRow({
  sort,
  onSort,
}: {
  sort: SortState | null;
  onSort: (next: SortState | null) => void;
}) {
  const cell = (key: SortKey, label: string, align: 'left' | 'right' = 'left') => (
    <Th align={align}>
      <SortButton sortKey={key} label={label} sort={sort} onSort={onSort} />
    </Th>
  );

  return (
    <tr>
      {cell('dirId', 'Trial')}
      {cell('phase', 'Phase')}
      {cell('agent', 'Agent')}
      {cell('status', 'Status')}
      <Th>Exception</Th>
      {cell('reward', 'Reward', 'right')}
      {cell('duration', 'Wall', 'right')}
      {cell('cost', 'Cost', 'right')}
      {cell('outputTokens', 'Out tokens', 'right')}
      <Th>Flags</Th>
    </tr>
  );
}

function SortButton({
  sortKey,
  label,
  sort,
  onSort,
}: {
  sortKey: SortKey;
  label: string;
  sort: SortState | null;
  onSort: (next: SortState | null) => void;
}) {
  const active = sort?.key === sortKey;
  const glyph = !active ? '' : sort.ascending ? '▲' : '▼';

  return (
    <button
      type="button"
      title={
        !active
          ? `Sort by ${label}`
          : sort.ascending
            ? `Sorted by ${label}, ascending`
            : `Sorted by ${label}, descending`
      }
      onClick={() => {
        // Third click returns to the archive's own order rather than sticking on a sort
        // the reader has to undo by hand.
        if (!active) onSort({ key: sortKey, ascending: true });
        else if (sort.ascending) onSort({ key: sortKey, ascending: false });
        else onSort(null);
      }}
      className={`inline-flex items-center gap-1 whitespace-nowrap ${
        active ? 'text-foreground' : 'hover:text-foreground'
      }`}
    >
      {label}
      <span aria-hidden="true" className="text-[9px] leading-none">
        {glyph}
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

const GROUP_COPY: Readonly<Record<TrialPhase, { title: string; detail: string }>> = {
  solve: {
    title: 'Solve',
    detail: 'The agents under test.',
  },
  validation: {
    title: 'Validation',
    detail:
      'Reference arms, not contestants — oracle applies the golden patch and is expected to pass, nop does nothing and is expected to fail. Their results calibrate the task, they do not rank agents.',
  },
};

function GroupRows({
  phase,
  trials,
  onOpen,
}: {
  phase: TrialPhase;
  trials: readonly Trial[];
  onOpen: (dirId: string) => void;
}) {
  const copy = GROUP_COPY[phase];

  return (
    <>
      <tr className="bg-surface-sunken">
        <th scope="colgroup" colSpan={COLUMN_COUNT} className="px-3 py-2 text-left">
          <span className="text-xs font-semibold text-foreground">{copy.title}</span>{' '}
          <span className="text-xs font-normal text-faint">
            · {pluralize(trials.length, 'trial')} · {copy.detail}
          </span>
        </th>
      </tr>
      {trials.map((trial) => (
        <TrialRow key={`${trial.phase}/${trial.dirId}`} trial={trial} onOpen={onOpen} />
      ))}
    </>
  );
}

function TrialRow({ trial, onOpen }: { trial: Trial; onOpen: (dirId: string) => void }) {
  const status = trialStatusAppearance(trial.status);
  const armHint = referenceArmHint(trial.agentSlug);

  return (
    <tr
      onClick={() => onOpen(trial.dirId)}
      className="cursor-pointer hover:bg-surface-sunken"
    >
      <Td mono>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onOpen(trial.dirId);
          }}
          className="break-path text-left text-foreground hover:underline"
        >
          {trial.dirId}
        </button>
      </Td>

      <Td className="text-muted">{trial.phase}</Td>

      <Td>
        <span className="break-path font-mono text-muted">{trial.agentSlug}</span>
        {armHint !== null ? (
          <Badge tone="info" glyph="◇" title={armHint} className="ml-1.5 align-middle">
            reference arm
          </Badge>
        ) : null}
      </Td>

      <Td>
        <Badge tone={status.tone} glyph={status.glyph} title={status.hint}>
          {status.label}
        </Badge>
      </Td>

      {/*
       * A SEPARATE cell, never an alternative to the status: a trial that scored a real
       * reward can still have hit an exception on the way there.
       */}
      <Td>
        {trial.exception === null ? (
          <span className="text-faint">{ABSENT}</span>
        ) : (
          <Badge
            tone="caution"
            glyph="⚡"
            title={`${trial.exception.type}: ${trial.exception.message}`}
          >
            {trial.exception.type}
          </Badge>
        )}
      </Td>

      <Td align="right" mono>
        {trial.reward == null ? (
          <span className="text-faint">{ABSENT}</span>
        ) : (
          trial.reward
        )}
      </Td>

      <Td align="right" mono>
        {trial.wallDurationMs == null ? (
          <span className="text-faint">{ABSENT}</span>
        ) : (
          formatDuration(trial.wallDurationMs)
        )}
      </Td>

      <Td align="right" mono>
        {trial.usage == null ? (
          <span className="text-faint">{ABSENT}</span>
        ) : (
          formatCost(trial.usage.costUsd)
        )}
      </Td>

      <Td align="right" mono>
        {trial.usage == null ? (
          <span className="text-faint">{ABSENT}</span>
        ) : (
          <span title={formatExactNumber(trial.usage.outputTokens)}>
            {formatCompactNumber(trial.usage.outputTokens)}
          </span>
        )}
      </Td>

      <Td>
        {trial.analysis === null ? (
          <span className="text-faint">{ABSENT}</span>
        ) : (
          <Badge
            tone="info"
            glyph="✎"
            title="A post-hoc LLM analysis of this trial is attached."
          >
            analysed
          </Badge>
        )}
      </Td>
    </tr>
  );
}

// ---------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------

/** Absent values always sort last, in both directions, so `null` never reads as zero. */
function compareNullable(a: number | null, b: number | null): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a - b;
}

function compare(a: Trial, b: Trial, key: SortKey): number {
  switch (key) {
    case 'dirId':
      return a.dirId.localeCompare(b.dirId);
    case 'phase':
      return PHASE_ORDER[a.phase] - PHASE_ORDER[b.phase];
    case 'agent':
      return a.agentSlug.localeCompare(b.agentSlug) || a.index - b.index;
    case 'status':
      return STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    case 'reward':
      return compareNullable(a.reward, b.reward);
    case 'duration':
      return compareNullable(a.wallDurationMs, b.wallDurationMs);
    case 'cost':
      return compareNullable(a.usage?.costUsd ?? null, b.usage?.costUsd ?? null);
    default:
      return compareNullable(a.usage?.outputTokens ?? null, b.usage?.outputTokens ?? null);
  }
}
