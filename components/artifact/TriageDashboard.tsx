'use client';

import { describeFamily } from '../../lib/domain/family';
import { ABSENT } from '../../lib/ui/format';
import {
  outcomeAppearance,
  reasonTagLabel,
  severityAppearance,
  toneClasses,
  toneText,
  verdictAppearance,
  type Tone,
} from '../../lib/ui/verdict';
import { Badge, Panel, PreformattedText } from '../ui/primitives';
import { StageWaterfall } from './StageWaterfall';
import type { Artifact, Diagnostic, TrialCounters } from '../../lib/domain/types';

/**
 * The landing view: what happened, and does it need my attention?
 *
 * Reads `artifact.triage` as its primary source — triage is the single place that
 * decides what belongs on the first screen, so this component never reaches past it
 * into the raw summaries except for the "at a glance" facts and the prose summary.
 *
 * This is the typographic register: generous spacing, one clear hierarchy, no tables.
 */
export function TriageDashboard({ artifact }: { artifact: Artifact }) {
  const { triage } = artifact;
  const judgeError = artifact.gate?.judgeError?.trim() ? artifact.gate.judgeError : null;
  const prose = artifact.gate?.textSummary ?? artifact.screen?.textSummary ?? null;

  return (
    <div className="space-y-6">
      <VerdictBanner artifact={artifact} />

      {judgeError ? <JudgeErrorBanner error={judgeError} /> : null}

      <StageWaterfall stages={triage.stages} blockingStage={triage.blockingStage} />

      {triage.counters.trials > 0 ? <TrialCountersRow counters={triage.counters} /> : null}

      {triage.warnings.length > 0 ? <Warnings warnings={triage.warnings} /> : null}

      <AtAGlance artifact={artifact} />

      {prose ? (
        <Panel title="Summary" description="Verbatim text from the harness.">
          <div className="p-4">
            <PreformattedText text={prose} />
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. Verdict banner
// ---------------------------------------------------------------------------

/**
 * The banner leads with the submission's OUTCOME, not the rubric panel's verdict.
 *
 * Those are two different facts and the corpus contains archives where they diverge:
 * `verdict: 'ok'` (the panel had no objection) alongside
 * `blocking_stage: 'difficulty_screen'` (the pipeline stopped anyway). Headlining the
 * verdict there paints a blocked submission green, which is the single most misleading
 * thing this screen could do. So: outcome large, verdict as a labelled chip beside it.
 */
function VerdictBanner({ artifact }: { artifact: Artifact }) {
  const { triage } = artifact;
  const outcome = outcomeAppearance(triage.outcome);
  const verdict =
    triage.headline === 'no_gate' ? null : verdictAppearance(triage.headline);
  const reason =
    triage.reasonTag && triage.reasonTag !== 'n/a' ? reasonTagLabel(triage.reasonTag) : null;

  return (
    <section
      role="status"
      aria-label={`Outcome: ${outcome.label}`}
      className={`rounded-lg px-5 py-5 ring-1 ring-inset ${toneClasses(outcome.tone)}`}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span aria-hidden="true" className="text-2xl leading-none">
          {outcome.glyph}
        </span>
        <h1 className="text-2xl font-semibold tracking-tight" title={outcome.hint}>
          {outcome.label}
        </h1>

        {verdict ? (
          <span className="flex items-center gap-1.5">
            <span className="text-xs text-muted">judge:</span>
            <Badge tone={verdict.tone} glyph={verdict.glyph} title={verdict.hint}>
              {verdict.label}
            </Badge>
          </span>
        ) : null}

        {reason ? <Badge tone={outcome.tone}>{reason}</Badge> : null}
      </div>

      <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-foreground">
        {triage.oneLine}
      </p>
    </section>
  );
}

// ---------------------------------------------------------------------------
// 2. Judge error caveat
// ---------------------------------------------------------------------------

/**
 * WHY this is a caveat and not a contradiction: a judge can record an error — a 429
 * blob, most often — and STILL return a verdict, including `ok`. That combination is
 * observed in the corpus and is not a bug to be resolved by picking one of the two.
 * The honest presentation is "here is the verdict, and here is the reason to trust it
 * less", never "these two facts disagree, one must be wrong".
 */
function JudgeErrorBanner({ error }: { error: string }) {
  return (
    <section
      role="status"
      aria-label="Judge error caveat"
      className={`rounded-lg px-4 py-4 ring-1 ring-inset ${toneClasses('caution')}`}
    >
      <p className="text-sm font-medium">
        The judge recorded an error but still returned a verdict.
      </p>
      <p className="mt-1 text-sm leading-relaxed">
        Treat the verdict above as provisional — the panel did not complete cleanly.
      </p>

      <details className="mt-3">
        <summary className="cursor-pointer text-xs font-medium">
          Show the recorded error
        </summary>
        <div className="mt-2">
          <PreformattedText text={error} maxHeight="20rem" />
        </div>
      </details>
    </section>
  );
}

// ---------------------------------------------------------------------------
// 4. Trial counters
// ---------------------------------------------------------------------------

function TrialCountersRow({ counters }: { counters: TrialCounters }) {
  const tiles: readonly { label: string; value: number; tone: Tone }[] = [
    { label: 'Trials', value: counters.trials, tone: 'info' },
    { label: 'Passed', value: counters.passed, tone: 'positive' },
    { label: 'Failed', value: counters.failed, tone: 'negative' },
    { label: 'Infra errors', value: counters.infraErrors, tone: 'caution' },
    // Incomplete is an absence of evidence, not a failure — always neutral.
    { label: 'Incomplete', value: counters.incomplete, tone: 'neutral' },
  ];

  return (
    <Panel title="Trials" description="Outcomes across every run in this archive.">
      <dl className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className="rounded-lg border border-border-subtle bg-surface-sunken px-3 py-3"
          >
            <dt className="text-xs font-medium text-faint">{tile.label}</dt>
            <dd
              className={`tnum mt-1 text-xl font-semibold ${
                tile.value > 0 ? toneText(tile.tone) : 'text-faint'
              }`}
            >
              {tile.value}
            </dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// 5. Warnings
// ---------------------------------------------------------------------------

function Warnings({ warnings }: { warnings: readonly Diagnostic[] }) {
  return (
    <Panel
      title="Warnings"
      description="Inconsistencies found while reading this archive. The Diagnostics view lists every note, including informational ones."
    >
      <ul className="divide-y divide-border-subtle">
        {warnings.map((warning, index) => {
          const appearance = severityAppearance(warning.severity);
          return (
            <li
              key={`${warning.code}-${index}`}
              role={warning.severity === 'error' ? 'alert' : 'status'}
              className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:gap-3"
            >
              <Badge tone={appearance.tone} glyph={appearance.glyph} className="shrink-0">
                {appearance.label}
              </Badge>
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-sm leading-relaxed text-foreground">{warning.message}</p>
                <p className="break-path font-mono text-xs text-faint">{warning.code}</p>
                <DetailDisclosure detail={warning.detail} />
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// 6. At a glance
// ---------------------------------------------------------------------------

function AtAGlance({ artifact }: { artifact: Artifact }) {
  const screen = artifact.screen;
  const meta = screen?.taskMetadata ?? null;

  const rows: { label: string; value: string }[] = [];

  // Screen rows are skipped wholesale when the difficulty screen never ran, rather
  // than rendered as a column of em-dashes.
  if (screen) {
    rows.push({ label: 'Difficulty', value: screen.difficulty || ABSENT });
    rows.push({ label: 'Solvable', value: screen.solvable ? 'Yes' : 'No' });

    if (meta?.category) rows.push({ label: 'Task category', value: meta.category });
    if (meta && meta.subcategories.length > 0) {
      rows.push({ label: 'Subcategories', value: meta.subcategories.join(', ') });
    }
    if (meta && meta.languages.length > 0) {
      rows.push({ label: 'Languages', value: meta.languages.join(', ') });
    }
    if (meta?.codebaseSize) rows.push({ label: 'Codebase size', value: meta.codebaseSize });
    if (meta?.numberOfMilestones != null) {
      rows.push({ label: 'Milestones', value: String(meta.numberOfMilestones) });
    }
  }

  rows.push({ label: 'Archive shape', value: describeFamily(artifact.family) });

  return (
    <Panel title="At a glance">
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 p-4 sm:grid-cols-2">
        {rows.map((row) => (
          <div key={row.label} className="min-w-0">
            <dt className="text-xs font-medium uppercase tracking-wide text-faint">
              {row.label}
            </dt>
            <dd className="break-path mt-0.5 text-sm text-foreground">{row.value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Shared
// ---------------------------------------------------------------------------

function DetailDisclosure({ detail }: { detail: unknown }) {
  if (detail === undefined || detail === null) return null;

  return (
    <details>
      <summary className="cursor-pointer text-xs font-medium text-muted">
        Detail
      </summary>
      <div className="mt-2">
        <PreformattedText text={stringifyDetail(detail)} maxHeight="16rem" />
      </div>
    </details>
  );
}

function stringifyDetail(detail: unknown): string {
  if (typeof detail === 'string') return detail;
  try {
    return JSON.stringify(detail, null, 2) ?? String(detail);
  } catch {
    return String(detail);
  }
}
