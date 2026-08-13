'use client';

/**
 * Per-test outcomes across every run of the difficulty screen.
 *
 * The dense register, with one hard constraint driving the whole design: a real archive
 * carries 365 tests × 4 runs = 1460 cells, of which 4 are failures in a single test.
 * A full grid renders the signal as one red pixel in a wall of green.
 */

import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';

import type { ScreenSummary, TestResultRow } from '../../lib/domain/types';
import { formatPercent, pluralize } from '../../lib/ui/format';
import { toneFill, toneText } from '../../lib/ui/verdict';
import { Badge, EmptyState, Panel, SectionLabel, Toggle } from '../ui/primitives';

/**
 * Below this many visible rows the plain list is cheaper than a virtualizer, in both
 * runtime and reading the code. The failures-first default keeps us under it in
 * practice; "show all tests" on a 365-test archive is what crosses the line.
 */
const VIRTUALIZE_ABOVE = 150;

const ESTIMATED_ROW_HEIGHT = 44;

export function TestsMatrix({ screen }: { screen: ScreenSummary }) {
  /**
   * WHY failures-first is the DEFAULT, not a filter the reader has to find: a test that
   * passed in every run carries no information — it is the expected state of all 365 of
   * them. The four cells that differ are the entire reason to open this view, and any
   * presentation that requires scrolling past 364 uniform green rows to reach them has
   * buried the finding it was built to surface. The full grid stays one click away for
   * anyone who wants to confirm the denominator.
   */
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);

  const tests = screen.tests;
  const runCount = useMemo(
    () => tests.reduce((max, row) => Math.max(max, row.outcomes.length), 0),
    [tests],
  );

  const everFailed = useMemo(
    () => tests.filter((row) => row.neverPassed || row.flaky),
    [tests],
  );

  const visible = useMemo(() => {
    const base = showAll ? tests : everFailed;
    const needle = deferredQuery.trim().toLowerCase();
    if (needle.length === 0) return base;
    return base.filter((row) => row.testId.toLowerCase().includes(needle));
  }, [showAll, tests, everFailed, deferredQuery]);

  const neverPassedCount = useMemo(
    () => tests.filter((row) => row.neverPassed).length,
    [tests],
  );
  const flakyCount = useMemo(() => tests.filter((row) => row.flaky).length, [tests]);

  const cellCount = tests.reduce((sum, row) => sum + row.outcomes.length, 0);
  const filtering = deferredQuery.trim().length > 0;
  const allGreen = everFailed.length === 0;

  if (tests.length === 0) {
    return (
      <EmptyState
        title="The difficulty screen recorded no tests"
        detail="No per-test results were written for this archive. The Files view shows exactly what it does contain."
      />
    );
  }

  return (
    <div className="space-y-6">
      <Headline
        everFailed={everFailed.length}
        total={tests.length}
        neverPassed={neverPassedCount}
        flaky={flakyCount}
        runCount={runCount}
        cellCount={cellCount}
      />

      <Panel
        title={showAll ? 'All tests' : 'Tests that ever failed'}
        description={
          showAll
            ? `Every test in the screen, ${pluralize(runCount, 'run')} each.`
            : 'Tests that passed in every run are hidden — they are the expected state and carry no signal.'
        }
        actions={
          <Toggle pressed={showAll} onChange={setShowAll}>
            {showAll ? `Showing all ${tests.length}` : `Show all ${tests.length}`}
          </Toggle>
        }
      >
        <div className="border-b border-border-subtle px-4 py-3">
          <label className="flex flex-col gap-1">
            <span className="sr-only">Filter by test id</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter by test id…"
              className="w-full rounded-md border border-border-subtle bg-surface-sunken px-2.5 py-1.5 font-mono text-xs text-foreground placeholder:text-faint"
            />
          </label>
          {filtering ? (
            <p className="mt-2 text-xs text-faint">
              {pluralize(visible.length, 'match', 'matches')} in{' '}
              {showAll ? 'all tests' : 'the failing set'}.
            </p>
          ) : null}
        </div>

        {!showAll && allGreen && !filtering ? (
          /* An affirmative, not an empty table: "nothing here" and "everything passed"
             look identical in a zero-row grid, and they mean opposite things. */
          <EmptyState
            title="Every test passed in every run"
            detail={`${pluralize(tests.length, 'test')} × ${pluralize(
              runCount,
              'run',
            )} = ${cellCount.toLocaleString('en-US')} outcomes, no failures. Use “Show all” to inspect the full grid.`}
          />
        ) : visible.length === 0 ? (
          <EmptyState
            title="No test matches this filter"
            detail={
              showAll
                ? 'Nothing in the screen matches that text.'
                : 'Nothing in the failing set matches that text. “Show all” widens the search to every test.'
            }
          />
        ) : (
          <TestRows rows={visible} runCount={runCount} />
        )}
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Headline
// ---------------------------------------------------------------------------

function Headline({
  everFailed,
  total,
  neverPassed,
  flaky,
  runCount,
  cellCount,
}: {
  everFailed: number;
  total: number;
  neverPassed: number;
  flaky: number;
  runCount: number;
  cellCount: number;
}) {
  const clean = everFailed === 0;

  return (
    <section className="rounded-lg border border-border-subtle bg-surface px-5 py-5">
      <p
        className={`text-2xl font-semibold tracking-tight ${
          clean ? toneText('positive') : toneText('negative')
        }`}
      >
        {everFailed} of {total} tests ever failed
      </p>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        {pluralize(total, 'test')} × {pluralize(runCount, 'run')} ={' '}
        <span className="tnum">{cellCount.toLocaleString('en-US')}</span> outcomes in total.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Badge
          tone={neverPassed > 0 ? 'negative' : 'neutral'}
          title="Failed in every run — a hard failure, not a flake."
        >
          {pluralize(neverPassed, 'never passed', 'never passed')}
        </Badge>
        <Badge
          tone={flaky > 0 ? 'caution' : 'neutral'}
          title="Mixed outcomes across runs — passed at least once and failed at least once."
        >
          {pluralize(flaky, 'flaky')}
        </Badge>
        <Badge tone="neutral" title="Passed in every run.">
          {total - everFailed} always passed
        </Badge>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

function TestRows({ rows, runCount }: { rows: readonly TestResultRow[]; runCount: number }) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const virtualize = rows.length > VIRTUALIZE_ABOVE;

  // The hook runs unconditionally; `count: 0` makes it inert on the common path so the
  // small default view stays a plain mapped list.
  const virtualizer = useVirtualizer({
    count: virtualize ? rows.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ESTIMATED_ROW_HEIGHT,
    overscan: 12,
  });

  return (
    <div>
      <div className="flex items-baseline gap-3 border-b border-border-subtle px-4 py-2">
        <div className="min-w-0 flex-1">
          <SectionLabel>Test</SectionLabel>
        </div>
        <div className="shrink-0" style={{ width: `${Math.max(runCount, 1) * 20}px` }}>
          <SectionLabel>Runs</SectionLabel>
        </div>
        <div className="w-16 shrink-0 text-right">
          <SectionLabel>Pass rate</SectionLabel>
        </div>
      </div>

      <div
        ref={scrollRef}
        className={virtualize ? 'max-h-[36rem] overflow-y-auto' : undefined}
      >
        {virtualize ? (
          <div className="relative" style={{ height: `${virtualizer.getTotalSize()}px` }}>
            {virtualizer.getVirtualItems().map((item) => {
              const row = rows[item.index];
              return (
                <div
                  key={row.testId}
                  data-index={item.index}
                  ref={virtualizer.measureElement}
                  className="absolute left-0 top-0 w-full"
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  <TestRow row={row} runCount={runCount} />
                </div>
              );
            })}
          </div>
        ) : (
          rows.map((row) => <TestRow key={row.testId} row={row} runCount={runCount} />)
        )}
      </div>
    </div>
  );
}

function TestRow({ row, runCount }: { row: TestResultRow; runCount: number }) {
  return (
    <div className="flex items-baseline gap-3 border-b border-border-subtle px-4 py-2 last:border-b-0">
      <div className="min-w-0 flex-1">
        {/* Ids run to 100+ characters (`bench/test_exo_eval.py::test_…`, jest names with
            `>` separators), so they wrap in place rather than widening the page. */}
        <p className="break-path font-mono text-xs leading-snug text-foreground" title={row.testId}>
          {row.testId}
        </p>
        {row.neverPassed || row.flaky ? (
          <p
            className={`mt-0.5 text-xs ${row.neverPassed ? toneText('negative') : toneText('caution')}`}
          >
            {row.neverPassed ? 'Never passed' : 'Flaky — mixed outcomes across runs'}
          </p>
        ) : null}
      </div>

      <div
        className="flex shrink-0 flex-wrap gap-1"
        style={{ width: `${Math.max(runCount, 1) * 20}px` }}
        role="img"
        aria-label={`${row.outcomes.filter((o) => o === 'passed').length} of ${row.outcomes.length} runs passed`}
      >
        {row.outcomes.map((outcome, index) => (
          <span
            key={index}
            title={`Run ${index + 1}: ${outcome}`}
            className={`block h-4 w-4 rounded-sm ${toneFill(
              outcome === 'passed' ? 'positive' : 'negative',
            )}`}
          />
        ))}
      </div>

      <div
        className={`tnum w-16 shrink-0 text-right font-mono text-xs ${
          row.passRate >= 1 ? 'text-muted' : toneText(row.passRate > 0 ? 'caution' : 'negative')
        }`}
      >
        {formatPercent(row.passRate, 0)}
      </div>
    </div>
  );
}
