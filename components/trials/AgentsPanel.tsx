'use client';

/**
 * Per-agent results from the difficulty screen.
 *
 * The dense register: one row per agent, numbers aligned down the column, no prose
 * except where a number would otherwise mislead.
 */

import { useMemo } from 'react';

import type { AgentAggregate, ScreenSummary, Trial } from '../../lib/domain/types';
import { formatPercent, pluralize } from '../../lib/ui/format';
import { referenceArmHint, toneClasses, toneText } from '../../lib/ui/verdict';
import {
  Badge,
  DenseTable,
  EmptyState,
  Panel,
  PreformattedText,
  SectionLabel,
  Td,
  Th,
} from '../ui/primitives';

/** Number of columns in the register — the group separator spans all of them. */
const COLUMN_COUNT = 7;

export function AgentsPanel({
  screen,
  trials,
}: {
  screen: ScreenSummary;
  trials: readonly Trial[];
}) {
  /**
   * WHY the split: `oracle` and `nop` are controls wired into the harness, not
   * competitors. Oracle applies the golden patch and should always pass; nop does
   * nothing and should always fail. Ranking them alongside the agents under test
   * invites the reader to compare scores that were never comparable, so they get their
   * own group with the contract spelled out. `isReferenceArm` is computed upstream —
   * we never re-derive it from the slug.
   */
  const contestants = useMemo(
    () => screen.agents.filter((agent) => !agent.isReferenceArm),
    [screen.agents],
  );
  const referenceArms = useMemo(
    () => screen.agents.filter((agent) => agent.isReferenceArm),
    [screen.agents],
  );

  /** Trial counts per slug — secondary provenance, not a headline number. */
  const trialsBySlug = useMemo(() => {
    const counts = new Map<string, number>();
    for (const trial of trials) {
      counts.set(trial.agentSlug, (counts.get(trial.agentSlug) ?? 0) + 1);
    }
    return counts;
  }, [trials]);

  const brokenControls = useMemo(
    () =>
      referenceArms
        .map((agent) => ({ agent, problem: brokenControlProblem(agent) }))
        .filter((row): row is { agent: AgentAggregate; problem: string } => row.problem !== null),
    [referenceArms],
  );

  const hasInvalid = screen.agents.some((agent) => agent.nInvalid > 0);
  const oracleCheck = screen.oracleCheckSummary?.trim() ? screen.oracleCheckSummary : null;

  if (screen.agents.length === 0) {
    return (
      <EmptyState
        title="The difficulty screen recorded no agents"
        detail="The screen either never ran or wrote an empty agents map. The Files view shows exactly what the archive does contain."
      />
    );
  }

  return (
    <div className="space-y-6">
      {brokenControls.length > 0 ? <BrokenControlBanner rows={brokenControls} /> : null}

      <Panel
        title="Agents"
        description={`${pluralize(contestants.length, 'agent')} under test${
          referenceArms.length > 0
            ? `, plus ${pluralize(referenceArms.length, 'reference arm')}`
            : ''
        }. Accuracy is successes over valid runs.`}
      >
        <DenseTable
          head={
            <tr>
              <Th>Agent</Th>
              <Th align="right">Accuracy</Th>
              <Th align="right">Successes / runs</Th>
              <Th align="right">Valid</Th>
              <Th align="right">Invalid</Th>
              <Th align="right">Agent timeouts</Th>
              <Th align="right">Other failures</Th>
            </tr>
          }
        >
          {contestants.map((agent) => (
            <AgentRow
              key={agent.slug}
              agent={agent}
              trialCount={trialsBySlug.get(agent.slug) ?? 0}
            />
          ))}

          {referenceArms.length > 0 ? (
            <tr>
              <td colSpan={COLUMN_COUNT} className="bg-surface-sunken px-3 py-2.5">
                <SectionLabel>Reference arms</SectionLabel>
                <p className="mt-1 text-xs normal-case tracking-normal text-faint">
                  Controls on the task itself, not contestants. Their scores calibrate the
                  screen; they do not rank against the agents above.
                </p>
              </td>
            </tr>
          ) : null}

          {referenceArms.map((agent) => (
            <AgentRow
              key={agent.slug}
              agent={agent}
              trialCount={trialsBySlug.get(agent.slug) ?? 0}
            />
          ))}
        </DenseTable>

        {hasInvalid ? (
          <p className="border-t border-border-subtle px-4 py-3 text-xs leading-relaxed text-muted">
            <span className="font-medium text-foreground">Invalid runs are excluded from the
            accuracy denominator.</span>{' '}
            Accuracy is successes ÷ valid runs, so an agent with invalid runs is scored over
            fewer runs than the trial table lists for it. The two views count different
            things on purpose — neither is wrong.
          </p>
        ) : null}
      </Panel>

      {oracleCheck ? (
        <Panel
          title="Oracle check"
          description="Verbatim from the harness — what happened when the golden patch was applied."
        >
          <div className="p-4">
            <PreformattedText text={oracleCheck} />
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

function AgentRow({ agent, trialCount }: { agent: AgentAggregate; trialCount: number }) {
  const hint = agent.isReferenceArm ? referenceArmHint(agent.slug) : null;
  const problem = brokenControlProblem(agent);
  const accuracyLabel = formatPercent(agent.accuracy);

  return (
    <tr>
      <Td>
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="break-path font-mono text-xs font-medium text-foreground"
              title={hint ?? undefined}
            >
              {agent.slug}
            </span>
            {agent.isReferenceArm ? (
              <Badge tone="info" title={hint ?? undefined}>
                Reference
              </Badge>
            ) : null}
            {problem ? (
              <Badge tone="negative" glyph="✕" title={problem}>
                Control broken
              </Badge>
            ) : null}
          </div>
          {hint ? <p className="text-xs leading-snug text-faint">{hint}</p> : null}
          {problem ? (
            <p className={`text-xs leading-snug ${toneText('negative')}`}>{problem}</p>
          ) : null}
          {trialCount > 0 ? (
            <p className="text-xs text-faint">{pluralize(trialCount, 'trial')} in this archive</p>
          ) : null}
          <InvalidReasons agent={agent} />
        </div>
      </Td>

      <Td align="right" mono>
        <span
          className={problem ? toneText('negative') : undefined}
          title={
            agent.nInvalid > 0
              ? `${agent.nSuccesses} of ${agent.nValid} valid runs; ${agent.nInvalid} invalid runs excluded from this denominator.`
              : `${agent.nSuccesses} of ${agent.nValid} valid runs.`
          }
        >
          {accuracyLabel}
          {agent.nInvalid > 0 ? <span className="text-faint">&#8202;†</span> : null}
        </span>
      </Td>

      <Td align="right" mono>
        {agent.nSuccesses} / {agent.nRuns}
      </Td>
      <Td align="right" mono>
        {agent.nValid}
      </Td>
      <Td align="right" mono className={agent.nInvalid > 0 ? toneText('caution') : undefined}>
        {agent.nInvalid}
      </Td>
      <Td align="right" mono className={agent.nAgentTimeouts > 0 ? toneText('caution') : undefined}>
        {agent.nAgentTimeouts}
      </Td>
      <Td align="right" mono className={agent.nOtherFailures > 0 ? toneText('caution') : undefined}>
        {agent.nOtherFailures}
      </Td>
    </tr>
  );
}

function InvalidReasons({ agent }: { agent: AgentAggregate }) {
  if (agent.invalidReasons.length === 0) return null;

  return (
    <details className="mt-0.5">
      <summary className="cursor-pointer text-xs font-medium text-muted">
        {pluralize(agent.invalidReasons.length, 'invalid reason')}
      </summary>
      <ul className="mt-1.5 space-y-1">
        {agent.invalidReasons.map((reason) => (
          <li key={reason.reason} className="break-path font-mono text-xs text-faint">
            {reason.reason} <span className="tnum text-muted">&times; {reason.count}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

// ---------------------------------------------------------------------------
// Broken controls
// ---------------------------------------------------------------------------

/**
 * A control that misbehaves says the TASK is broken, which outranks every agent score
 * on the page: an oracle that cannot pass means the golden patch does not satisfy the
 * tests, and a nop that passes means the tests pass without any work at all. Either
 * way the accuracy column below is measuring nothing.
 */
function brokenControlProblem(agent: AgentAggregate): string | null {
  if (!agent.isReferenceArm) return null;
  if (!Number.isFinite(agent.accuracy)) return null;

  if (agent.slug === 'oracle' && agent.accuracy < 1) {
    return 'The oracle applies the golden patch and should score 100%. It did not — the task’s own reference solution does not pass its tests, so every score on this screen is suspect.';
  }
  if (agent.slug === 'nop' && agent.accuracy > 0) {
    return 'The nop arm does nothing and should score 0%. It scored above zero — the tests pass without any work, so this task does not measure what it claims to.';
  }
  return null;
}

function BrokenControlBanner({
  rows,
}: {
  rows: readonly { agent: AgentAggregate; problem: string }[];
}) {
  return (
    <section
      role="alert"
      aria-label="Reference arm failure"
      className={`rounded-lg px-4 py-4 ring-1 ring-inset ${toneClasses('negative')}`}
    >
      <p className="text-sm font-medium">A reference arm did not behave as designed.</p>
      <ul className="mt-2 space-y-2">
        {rows.map(({ agent, problem }) => (
          <li key={agent.slug} className="text-sm leading-relaxed">
            <span className="break-path font-mono text-xs font-semibold">{agent.slug}</span>{' '}
            <span className="tnum">({formatPercent(agent.accuracy)})</span> — {problem}
          </li>
        ))}
      </ul>
    </section>
  );
}
