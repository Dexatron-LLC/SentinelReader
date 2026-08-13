'use client';

/**
 * The rubric-panel judge view.
 *
 * Built from the structured `ratings`, NOT from `judge.formattedReport`. The harness's
 * own report is hard-wrapped at 80 columns destructively — it splits words and
 * citations mid-token — while the structured ratings carry the same prose intact. The
 * pre-rendered report is kept at the bottom as a verbatim fallback only.
 */

import type { JudgeReport } from '../../lib/domain/types';
import { ABSENT, formatTimestamp } from '../../lib/ui/format';
import { reasonTagLabel, verdictAppearance } from '../../lib/ui/verdict';
import {
  Badge,
  EmptyState,
  MetaChip,
  Panel,
  PreformattedText,
} from '../ui/primitives';
import { AxisRow } from './AxisRow';
import { CopyButton, FormattedReport } from './FormattedReport';

export function JudgeRubric({ judge }: { judge: JudgeReport }) {
  const verdict = verdictAppearance(judge.verdict);
  const reason = reasonTagLabel(judge.reasonTag);

  const { rated, total } = judge.coverage;
  const coverageComplete = total > 0 && rated >= total;

  /*
   * NO SINGLE AGGREGATE SCORE WHEN COVERAGE IS PARTIAL.
   *
   * A panel score averaged over 4 axes is computed on a different axis set than one
   * averaged over 10, so the two numbers are not comparable — showing one invites
   * exactly the false comparison it looks like it supports. When coverage is
   * incomplete the fraction is shown in its place. Do not "restore" a mean here.
   */
  const finals = judge.axes
    .map((a) => a.final)
    .filter((n): n is number => n !== null);
  const overall =
    coverageComplete && finals.length > 0
      ? finals.reduce((a, b) => a + b, 0) / finals.length
      : null;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* ---------------------------------------------------------------- header */}
      <Panel>
        <div className="flex flex-col gap-3 px-4 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={verdict.tone} glyph={verdict.glyph} title={verdict.hint}>
              {verdict.label}
            </Badge>
            {reason ? <Badge tone="neutral">{reason}</Badge> : null}
            {judge.passed !== null ? (
              <Badge
                tone={judge.passed ? 'positive' : 'negative'}
                title="rubric_panel_judge — whether the panel itself passed the submission."
              >
                panel {judge.passed ? 'passed' : 'did not pass'}
              </Badge>
            ) : null}
          </div>

          <h1 className="text-lg font-semibold text-foreground break-path">
            {judge.taskName ?? ABSENT}
          </h1>

          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
            {judge.profile ? <MetaChip label="profile" value={judge.profile} /> : null}
            <MetaChip label="judged" value={formatTimestamp(judge.timestamp)} />
            <MetaChip
              label={judge.judges.length === 1 ? 'judge' : 'judges'}
              value={judge.judges.length > 0 ? judge.judges.join(', ') : ABSENT}
            />
          </div>

          {/* ------------------------------------------------- coverage headline */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border-subtle pt-3">
            <span className="text-sm text-muted">
              <span className="font-mono tnum text-foreground">
                {rated} of {total}
              </span>{' '}
              axes rated by every judge
            </span>

            {overall === null ? (
              <span className="text-xs text-faint">
                No overall score shown: it would be averaged over a different axis set
                than a fully-rated panel&apos;s, so the two would not be comparable.
              </span>
            ) : (
              <span className="text-sm text-muted">
                overall{' '}
                <span className="font-mono tnum text-foreground">
                  {overall.toFixed(2)}/5
                </span>
              </span>
            )}
          </div>
        </div>
      </Panel>

      {/* ------------------------------------------------------- degraded banner */}
      {judge.degraded ? <DegradedBanner judge={judge} /> : null}

      {/* ------------------------------------------------------------ axis list */}
      <Panel
        title="Rubric axes"
        description="Registry order — the same axis sits in the same place in every archive."
      >
        {judge.axes.length === 0 ? (
          <EmptyState
            title="No rubric axes in this report"
            detail="The panel produced a verdict but no per-axis ratings, so there is nothing to break down."
          />
        ) : (
          <div>
            {/* Already in canonical registry order — never re-sort here. */}
            {judge.axes.map((axis) => (
              <AxisRow key={axis.axis} axis={axis} judges={judge.judges} />
            ))}
          </div>
        )}
      </Panel>

      {/* ------------------------------------------------------ reviewed files */}
      <ReviewedFiles files={judge.reviewedFiles} />

      {/* ------------------------------------------------------ original report */}
      {judge.formattedReport ? (
        <Panel>
          <details className="group px-4 py-3">
            <summary className="cursor-pointer list-none text-sm font-medium text-muted hover:text-foreground">
              <span className="inline-block w-3 group-open:rotate-90" aria-hidden="true">
                ›
              </span>
              Original 80-column report
            </summary>
            <p className="mt-2 max-w-[70ch] text-xs text-faint">
              The harness&apos;s own rendering, shown verbatim. It is hard-wrapped
              through words and citations, which is why the view above is built from the
              structured ratings instead.
            </p>
            <div className="mt-3">
              <FormattedReport text={judge.formattedReport} />
            </div>
          </details>
        </Panel>
      ) : null}
    </div>
  );
}

/**
 * Why this run's numbers should be read with care.
 *
 * The subtle case, and a real one: a judge can record a 429 in `error` and still return
 * `verdict: 'ok'`. That is not a contradiction to be resolved in the UI — the verdict is
 * reported verbatim and the error is presented as a CAVEAT on it. Do not suppress
 * either one to make them agree.
 */
function DegradedBanner({ judge }: { judge: JudgeReport }) {
  const { rated, total } = judge.coverage;
  const partial = rated < total;

  return (
    <section className="rounded-lg border border-border-subtle bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="caution" glyph="!">
          degraded run
        </Badge>
        <span className="text-sm text-muted">
          This panel&apos;s scores are not directly comparable to a clean run&apos;s.
        </span>
      </div>

      <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-5 text-sm text-muted marker:text-faint">
        {judge.error !== null ? (
          <li>
            The panel recorded an error while judging. The verdict above
            {judge.verdict !== null ? ` (${verdictAppearance(judge.verdict).label})` : ''}{' '}
            is still what the harness reported — treat the error as a caveat on it, not
            as a contradiction of it.
          </li>
        ) : null}
        {partial ? (
          <li>
            Only {rated} of {total} axes were rated by every judge, so there is no panel
            score for the remaining {total - rated}.
          </li>
        ) : null}
      </ul>

      {judge.error !== null ? (
        <details className="group mt-3">
          <summary className="cursor-pointer list-none text-xs font-medium text-muted hover:text-foreground">
            <span className="inline-block w-3 group-open:rotate-90" aria-hidden="true">
              ›
            </span>
            Judge error
          </summary>
          <div className="mt-2 min-w-0">
            <PreformattedText text={judge.error} maxHeight="16rem" />
          </div>
        </details>
      ) : null}
    </section>
  );
}

/**
 * The cited files are the only trace of what the panel actually looked at.
 *
 * In judge-only archives those files are NOT in the zip, so these are references with
 * nothing behind them — rendered as copyable text rather than links, because a link
 * that resolves to nothing is worse than plain text that reads as a reference.
 */
function ReviewedFiles({ files }: { files: readonly string[] }) {
  return (
    <Panel
      title="What was reviewed"
      description="Files cited across the judges' justifications."
      actions={
        files.length > 0 ? (
          <CopyButton text={files.join('\n')} label="Copy paths" title="Copy all paths" />
        ) : undefined
      }
    >
      {files.length === 0 ? (
        <EmptyState
          title="No files cited"
          detail="The judges' justifications contain no [file:line] references, so there is no record of which files were read."
        />
      ) : (
        <div className="px-4 py-3">
          <p className="max-w-[70ch] text-xs text-faint">
            References only — in a judge-only archive these files are not present in the
            zip, so there is nothing to open.
          </p>
          <ul className="mt-3 flex flex-col gap-1">
            {files.map((file) => (
              <li
                key={file}
                className="rounded bg-surface-sunken px-2 py-1 font-mono text-xs text-muted select-all break-path"
              >
                {file}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
