'use client';

import { useVirtualizer } from '@tanstack/react-virtual';
import { useMemo, useRef, useState } from 'react';

import { ABSENT, formatPercent, pluralize } from '../../lib/ui/format';
import { toneText } from '../../lib/ui/verdict';
import {
  Badge,
  DenseTable,
  EmptyState,
  Panel,
  PreformattedText,
  SectionLabel,
  Td,
  Th,
  Toggle,
} from '../ui/primitives';
import type { VerifierReport, VerifierTest } from '../../lib/domain/types';

/** Above this many rows the test list is virtualized; below it, plain rendering is simpler. */
const VIRTUALIZE_ABOVE = 100;
const ROW_HEIGHT = 30;

export function VerifierPanel({ verifier }: { verifier: VerifierReport }) {
  return (
    <div className="space-y-4">
      <Headline verifier={verifier} />
      <MissingRequired verifier={verifier} />
      <UnexpectedFailures verifier={verifier} />
      <ProblemFlags verifier={verifier} />
      <TestList tests={verifier.tests} />
      <StreamPanel label="stdout" text={verifier.stdout} />
      <StreamPanel label="stderr" text={verifier.stderr} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Headline
// ---------------------------------------------------------------------------

function Headline({ verifier }: { verifier: VerifierReport }) {
  const { requiredTestsCount, passedTestsCount, success, reward } = verifier;
  const ratio = requiredTestsCount > 0 ? passedTestsCount / requiredTestsCount : null;

  // Reward is BINARY. A near-miss scores exactly the same as a total miss, and that is
  // the single most misread fact in this whole view — so it is stated in words, not left
  // to be inferred from a `0.0` sitting next to "30 / 31".
  const nearMiss = !success && passedTestsCount > 0;

  return (
    <Panel
      title="Verifier"
      description="The harness's own scoring run over the agent's diff."
    >
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
          <p className="tnum text-2xl font-semibold text-foreground">
            {passedTestsCount} / {requiredTestsCount}
          </p>
          <p className="text-sm text-muted">
            required tests passed
            {ratio !== null ? ` (${formatPercent(ratio)})` : ''}
          </p>
          <Badge
            tone={success ? 'positive' : 'negative'}
            glyph={success ? '✓' : '✕'}
            title={success ? 'The verifier reported success.' : 'The verifier reported failure.'}
          >
            {success ? 'success' : 'not successful'}
          </Badge>
        </div>

        {nearMiss ? (
          <p className={`text-sm leading-relaxed ${toneText('caution')}`}>
            {passedTestsCount} of {requiredTestsCount} required tests passed and the reward is
            still {reward ?? 0}. Reward here is <strong>binary</strong>: every required test
            must pass, so a single missing test scores exactly the same as passing none of
            them. A near-miss is not partial credit.
          </p>
        ) : null}

        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          <Fact label="Reward" value={reward == null ? ABSENT : String(reward)} mono />
          <Fact
            label="reward.txt"
            value={verifier.rewardTxt == null ? ABSENT : String(verifier.rewardTxt)}
            mono
          />
          <Fact label="Parser framework" value={verifier.parserFramework ?? ABSENT} />
          <Fact
            label="Exit code"
            value={verifier.rawExitCode == null ? ABSENT : String(verifier.rawExitCode)}
            mono
          />
        </dl>
      </div>
    </Panel>
  );
}

function Fact({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-faint">{label}</dt>
      <dd className={`break-path mt-0.5 text-sm text-foreground ${mono ? 'font-mono tnum' : ''}`}>
        {value}
      </dd>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The money view
// ---------------------------------------------------------------------------

function MissingRequired({ verifier }: { verifier: VerifierReport }) {
  const missing = verifier.missingRequiredTests;

  return (
    <Panel
      title="Missing required tests"
      description="Required tests that did not pass — this is what blocked the trial."
    >
      {missing.length === 0 ? (
        <div className="px-4 py-4">
          <p className="text-sm text-muted">
            No required test is missing.{' '}
            {verifier.success
              ? 'Every required test passed.'
              : 'The trial failed for some other reason — check the flags and streams below.'}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-border-subtle">
          {missing.map((name) => (
            <li key={name} className="flex items-start gap-2 px-4 py-2">
              <Badge tone="negative" glyph="✕" className="shrink-0">
                blocked
              </Badge>
              <code className="break-path min-w-0 flex-1 font-mono text-xs text-foreground">
                {name}
              </code>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function UnexpectedFailures({ verifier }: { verifier: VerifierReport }) {
  const failures = verifier.unexpectedFailures;
  if (failures.length === 0) return null;

  return (
    <Panel
      title="Pass-to-pass regressions"
      description="Tests that passed before the agent's change and fail after it. These are breakages the agent introduced, not requirements it missed."
    >
      <ul className="divide-y divide-border-subtle">
        {failures.map((name) => (
          <li key={name} className="flex items-start gap-2 px-4 py-2">
            <Badge tone="caution" glyph="↯" className="shrink-0">
              regression
            </Badge>
            <code className="break-path min-w-0 flex-1 font-mono text-xs text-foreground">
              {name}
            </code>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/**
 * `unparsedProcessFailure` is emitted only by some harness versions, so `null` means
 * "this archive does not record it" — not `false`. It is rendered only when non-null.
 */
function ProblemFlags({ verifier }: { verifier: VerifierReport }) {
  const hasInfra = verifier.infrastructureError !== null;
  const hasUnparsed = verifier.unparsedProcessFailure !== null;
  if (!hasInfra && !hasUnparsed) return null;

  return (
    <Panel title="Verifier problems">
      <div className="space-y-3 p-4">
        {hasInfra ? (
          <div>
            <SectionLabel>Infrastructure error</SectionLabel>
            <div className="mt-2">
              <PreformattedText text={verifier.infrastructureError ?? ''} maxHeight="16rem" />
            </div>
          </div>
        ) : null}

        {hasUnparsed ? (
          <div className="flex flex-wrap items-center gap-2">
            <SectionLabel>Unparsed process failure</SectionLabel>
            <Badge
              tone={verifier.unparsedProcessFailure ? 'caution' : 'neutral'}
              glyph={verifier.unparsedProcessFailure ? '!' : '·'}
              title="The verifier process failed in a way the output parser could not interpret."
            >
              {verifier.unparsedProcessFailure ? 'yes' : 'no'}
            </Badge>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

function TestList({ tests }: { tests: readonly VerifierTest[] }) {
  const [showAll, setShowAll] = useState(false);
  // The virtualizer measures its scroll container, and a closed `<details>` has none —
  // so the list is only mounted once the disclosure is actually open.
  const [open, setOpen] = useState(false);

  const failed = useMemo(() => tests.filter((test) => test.status === 'FAILED'), [tests]);
  const visible = showAll ? tests : failed;

  if (tests.length === 0) {
    return (
      <Panel title="Tests">
        <EmptyState
          title="The verifier recorded no individual tests"
          detail="Only the aggregate result is present in this archive."
        />
      </Panel>
    );
  }

  return (
    <Panel
      title="Tests"
      description={`${pluralize(tests.length, 'test')} collected, ${failed.length} failed.`}
    >
      <details
        className="px-4 py-3"
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary className="cursor-pointer text-xs font-medium text-muted">
          Show the full test list
        </summary>

        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Toggle pressed={!showAll} onChange={(next) => setShowAll(!next)}>
              Failed only ({failed.length})
            </Toggle>
            <Toggle pressed={showAll} onChange={(next) => setShowAll(next)}>
              All ({tests.length})
            </Toggle>
          </div>

          {visible.length === 0 ? (
            <EmptyState
              title="No failed tests"
              detail="Every collected test passed. Switch to “All” to see them."
            />
          ) : !open ? null : visible.length > VIRTUALIZE_ABOVE ? (
            <VirtualTestRows tests={visible} />
          ) : (
            <PlainTestRows tests={visible} />
          )}
        </div>
      </details>
    </Panel>
  );
}

function PlainTestRows({ tests }: { tests: readonly VerifierTest[] }) {
  return (
    <DenseTable
      head={
        <tr>
          <Th className="w-24">Status</Th>
          <Th>Test</Th>
          <Th className="w-32">Source</Th>
        </tr>
      }
    >
      {tests.map((test, index) => (
        <tr key={`${test.rawName}-${index}`}>
          <Td>
            <TestStatus status={test.status} />
          </Td>
          <Td mono className="break-path">
            <span title={test.rawName}>{test.name}</span>
          </Td>
          <Td className="text-faint">{test.source || ABSENT}</Td>
        </tr>
      ))}
    </DenseTable>
  );
}

/** Only reached above {@link VIRTUALIZE_ABOVE} rows; the corpus tops out around 336. */
function VirtualTestRows({ tests }: { tests: readonly VerifierTest[] }) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: tests.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  return (
    <div
      ref={scrollRef}
      className="max-h-96 overflow-auto rounded-md border border-border-subtle"
    >
      <div style={{ height: virtualizer.getTotalSize() }} className="relative w-full">
        {virtualizer.getVirtualItems().map((item) => {
          const test = tests[item.index];
          return (
            <div
              key={item.key}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: item.size,
                transform: `translateY(${item.start}px)`,
              }}
              className="flex items-center gap-3 border-b border-border-subtle px-3 text-xs"
            >
              <TestStatus status={test.status} />
              <code
                className="min-w-0 flex-1 truncate font-mono text-foreground"
                title={test.rawName}
              >
                {test.name}
              </code>
              <span className="shrink-0 text-faint">{test.source || ABSENT}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TestStatus({ status }: { status: VerifierTest['status'] }) {
  return status === 'PASSED' ? (
    <Badge tone="positive" glyph="✓">
      passed
    </Badge>
  ) : (
    <Badge tone="negative" glyph="✕">
      failed
    </Badge>
  );
}

// ---------------------------------------------------------------------------
// Streams
// ---------------------------------------------------------------------------

/**
 * `stderr` is frequently zero bytes in this corpus. A silently blank panel reads as a
 * loading bug, so "captured, and it was empty" is stated explicitly — and distinguished
 * from "this archive has no stderr at all".
 */
function StreamPanel({ label, text }: { label: string; text: string | null }) {
  const absent = text === null;
  const empty = !absent && text.trim() === '';

  return (
    <Panel title={label}>
      <div className="px-4 py-3">
        {absent ? (
          <p className="text-xs text-faint">
            No <code className="font-mono">{label}</code> was recorded for this trial.
          </p>
        ) : empty ? (
          <p className="text-xs text-faint">
            Captured, and it was empty — 0 bytes. Nothing was written to{' '}
            <code className="font-mono">{label}</code>.
          </p>
        ) : (
          <details>
            <summary className="cursor-pointer text-xs font-medium text-muted">
              Show {label} ({text.length.toLocaleString('en-US')} chars)
            </summary>
            <div className="mt-2">
              <PreformattedText text={text} />
            </div>
          </details>
        )}
      </div>
    </Panel>
  );
}
