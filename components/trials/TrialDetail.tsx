'use client';

import { useEffect, useMemo, useState } from 'react';

import { useViewState, type TrialTab } from '../../hooks/useViewState';
import {
  ABSENT,
  formatBytes,
  formatCompactNumber,
  formatCost,
  formatDuration,
  formatExactNumber,
  formatTimestamp,
} from '../../lib/ui/format';
import { referenceArmHint, trialStatusAppearance } from '../../lib/ui/verdict';
import type { ArtifactArchive } from '../../lib/zip/archive';
import {
  Badge,
  Button,
  EmptyState,
  MetaChip,
  Panel,
  PreformattedText,
  SectionLabel,
} from '../ui/primitives';
import { ExceptionPanel } from './ExceptionPanel';
import { PhaseWaterfall } from './PhaseWaterfall';
import { VerifierPanel } from './VerifierPanel';
import type { Artifact, Trial, TrialAnalysis } from '../../lib/domain/types';

export function TrialDetail({
  artifact,
  archive,
  trial,
}: {
  artifact: Artifact;
  archive: ArtifactArchive;
  trial: Trial;
}) {
  const { tab, navigate } = useViewState();

  const tabs = useMemo<readonly { id: TrialTab; label: string }[]>(() => {
    // `overview` and `raw` are unconditional: raw is the escape hatch that keeps an
    // unmodelled field reachable when the corpus drifts, so it must never be hidden.
    const list: { id: TrialTab; label: string }[] = [{ id: 'overview', label: 'Overview' }];
    if (trial.verifier !== null) list.push({ id: 'verifier', label: 'Verifier' });
    if (trial.exception !== null) list.push({ id: 'exception', label: 'Exception' });
    if (
      trial.hasAgentDir ||
      trial.trajectoryPath !== null ||
      trial.flatLogPath !== null ||
      trial.sessionPaths.length > 0
    ) {
      list.push({ id: 'transcript', label: 'Transcript' });
    }
    list.push({ id: 'raw', label: 'Raw' });
    return list;
  }, [trial]);

  return (
    <div className="space-y-5">
      <Header artifact={artifact} trial={trial} onBack={() => navigate({ view: 'trials' })} />

      <nav className="flex flex-wrap gap-1 border-b border-border-subtle" aria-label="Trial sections">
        {tabs.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-current={tab === entry.id ? 'page' : undefined}
            onClick={() => navigate({ tab: entry.id })}
            className={`-mb-px border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
              tab === entry.id
                ? 'border-accent text-foreground'
                : 'border-transparent text-muted hover:text-foreground'
            }`}
          >
            {entry.label}
          </button>
        ))}
      </nav>

      {renderTab()}
    </div>
  );

  function renderTab() {
    switch (tab) {
      case 'verifier':
        return trial.verifier !== null ? (
          <VerifierPanel verifier={trial.verifier} />
        ) : (
          <EmptyState
            title="This trial produced no verifier output"
            detail="It crashed before verification ran, so there is no score to show. The Overview tab's phase timeline shows how far it got."
          />
        );

      case 'exception':
        return <ExceptionTab archive={archive} trial={trial} />;

      case 'transcript':
        return <TranscriptTab trial={trial} />;

      case 'raw':
        return <RawTab archive={archive} trial={trial} />;

      default:
        return <OverviewTab trial={trial} />;
    }
  }
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

function Header({
  artifact,
  trial,
  onBack,
}: {
  artifact: Artifact;
  trial: Trial;
  onBack: () => void;
}) {
  const status = trialStatusAppearance(trial.status);
  const armHint = referenceArmHint(trial.agentSlug);

  return (
    <header className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-path font-mono text-lg font-semibold text-foreground">
            {trial.dirId}
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            {trial.phase} trial · {artifact.trials.length} in this archive
            {trial.taskName ? ` · ${trial.taskName}` : ''}
          </p>
        </div>
        <Button onClick={onBack}>← All trials</Button>
      </div>

      {/*
       * The status badge and the exception chip are shown TOGETHER and independently.
       * A trial can be `failed` — verified, scored, all four phases complete — and still
       * carry an `ApiRateLimitError`. Showing one instead of the other would suppress a
       * fact that is genuinely true.
       */}
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={status.tone} glyph={status.glyph} title={status.hint}>
          {status.label}
        </Badge>
        {trial.exception !== null ? (
          <Badge
            tone="caution"
            glyph="⚡"
            title={`${trial.exception.type}: ${trial.exception.message}`}
          >
            {trial.exception.type}
          </Badge>
        ) : null}
        {armHint !== null ? (
          <Badge tone="info" glyph="◇" title={armHint}>
            reference arm
          </Badge>
        ) : null}
        {trial.analysis !== null ? (
          <Badge tone="info" glyph="✎" title="A post-hoc LLM analysis is attached.">
            analysed
          </Badge>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border-subtle bg-surface px-4 py-3">
        <MetaChip label="agent" value={trial.agentName ?? ABSENT} />
        <MetaChip label="version" value={trial.agentVersion ?? ABSENT} />
        <MetaChip label="model" value={trial.modelName ?? ABSENT} />
        <MetaChip
          label="harness trial id"
          value={
            <span title="The harness's own internal trial name. Display and provenance only — it joins to nothing.">
              {trial.harnessTrialName ?? ABSENT}
            </span>
          }
        />
        <MetaChip label="started" value={formatTimestamp(trial.startedAt)} />
        <MetaChip label="finished" value={formatTimestamp(trial.finishedAt)} />
        <MetaChip label="wall" value={formatDuration(trial.wallDurationMs)} />
        <MetaChip
          label="tokens out"
          value={
            trial.usage === null ? (
              ABSENT
            ) : (
              <span title={formatExactNumber(trial.usage.outputTokens)}>
                {formatCompactNumber(trial.usage.outputTokens)}
              </span>
            )
          }
        />
        <MetaChip
          label="cost"
          value={trial.usage === null ? ABSENT : formatCost(trial.usage.costUsd)}
        />
      </div>
    </header>
  );
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

function OverviewTab({ trial }: { trial: Trial }) {
  return (
    <div className="space-y-4">
      <Panel title="Timeline" description="The four harness phases, in the order they run.">
        <div className="p-4">
          <PhaseWaterfall phases={trial.phases} />
        </div>
      </Panel>

      <UsagePanel trial={trial} />

      {trial.analysis !== null ? <AnalysisPanel analysis={trial.analysis} /> : null}
    </div>
  );
}

/**
 * `usage` is `null` for crashed trials AND for `oracle`/`nop`, where every field is
 * recorded as `null` — "not measured", not "measured as zero". Saying so beats printing
 * a misleading `$0.00`.
 */
function UsagePanel({ trial }: { trial: Trial }) {
  const usage = trial.usage;

  return (
    <Panel title="Usage and cost">
      {usage === null ? (
        <div className="px-4 py-4">
          <p className="text-xs text-faint">
            No token usage was measured for this trial. Reference arms record none by design,
            and a trial that crashed before the agent ran has none to record. This is not a
            usage of zero.
          </p>
        </div>
      ) : (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 sm:grid-cols-4">
          <UsageFact label="Input tokens" value={usage.inputTokens} />
          <UsageFact label="Cache tokens" value={usage.cacheTokens} />
          <UsageFact label="Output tokens" value={usage.outputTokens} />
          <div className="min-w-0">
            <dt className="text-xs font-medium uppercase tracking-wide text-faint">Cost</dt>
            <dd className="tnum mt-0.5 font-mono text-sm text-foreground">
              {formatCost(usage.costUsd)}
            </dd>
          </div>
        </dl>
      )}
    </Panel>
  );
}

function UsageFact({ label, value }: { label: string; value: number }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-faint">{label}</dt>
      <dd
        className="tnum mt-0.5 font-mono text-sm text-foreground"
        title={formatExactNumber(value)}
      >
        {formatCompactNumber(value)}
      </dd>
    </div>
  );
}

function AnalysisPanel({ analysis }: { analysis: TrialAnalysis }) {
  return (
    <Panel
      title="Post-hoc analysis"
      description="An LLM's read of why this trial went the way it did. Secondary evidence — it did not run the code."
    >
      <div className="space-y-4 p-4">
        {analysis.error !== null ? (
          <p className="text-xs text-faint">
            The analysis recorded an error: <span className="font-mono">{analysis.error}</span>
          </p>
        ) : null}

        <div>
          <SectionLabel>Summary</SectionLabel>
          <p className="mt-1 text-sm leading-relaxed text-foreground">{analysis.summary}</p>
        </div>

        {analysis.checks.length > 0 ? (
          <div>
            <SectionLabel>Checks</SectionLabel>
            <ul className="mt-2 divide-y divide-border-subtle rounded-md border border-border-subtle">
              {analysis.checks.map((check, index) => (
                <li key={`${check.id}-${index}`} className="flex gap-3 px-3 py-2">
                  <Badge
                    tone={check.outcome === 'pass' ? 'positive' : 'negative'}
                    glyph={check.outcome === 'pass' ? '✓' : '✕'}
                    className="shrink-0"
                  >
                    {check.outcome}
                  </Badge>
                  <div className="min-w-0 flex-1">
                    <p className="break-path font-mono text-xs text-foreground">{check.id}</p>
                    <p className="mt-1 text-xs leading-relaxed text-muted">{check.explanation}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {analysis.costUsd !== null ? (
          <p className="text-xs text-faint">Analysis cost {formatCost(analysis.costUsd)}.</p>
        ) : null}
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Exception
// ---------------------------------------------------------------------------

function ExceptionTab({ archive, trial }: { archive: ArtifactArchive; trial: Trial }) {
  const rawPath = trial.exception?.rawTextPath ?? null;
  const raw = useArchiveText(archive, rawPath);

  if (trial.exception === null) {
    return (
      <EmptyState
        title="No exception was recorded for this trial"
        detail="The harness wrote neither an exception.txt nor a structured exception record. Note that the absence of an exception says nothing about whether the trial passed — the two are independent."
      />
    );
  }

  if (rawPath !== null && raw.status === 'loading') {
    return <Loading what="exception.txt" path={rawPath} />;
  }

  return (
    <div className="space-y-4">
      {raw.status === 'error' ? <LoadError path={rawPath} message={raw.error} /> : null}
      <ExceptionPanel exception={trial.exception} rawText={raw.text} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Transcript (milestone 2)
// ---------------------------------------------------------------------------

function TranscriptTab({ trial }: { trial: Trial }) {
  return (
    <Panel title="Transcript">
      <EmptyState
        title="The trajectory viewer is not built yet"
        detail="Milestone 2 renders the agent's step-by-step trace. Until then, the raw files are listed below and every one of them is downloadable from the Files view."
      >
        <dl className="mt-4 w-full max-w-xl space-y-2 text-left">
          <PathRow
            label="trajectory.json"
            path={trial.trajectoryPath}
            note={
              trial.trajectoryPath === null
                ? undefined
                : `${formatBytes(trial.trajectoryBytes)} uncompressed`
            }
          />
          <PathRow label="flat agent log" path={trial.flatLogPath} />
          {trial.sessionPaths.map((path) => (
            <PathRow key={path} label="session transcript" path={path} />
          ))}
          {!trial.hasAgentDir ? (
            <p className="text-xs text-faint">
              This trial has no <code className="font-mono">agent/</code> directory at all —
              expected for <code className="font-mono">nop</code>, and for trials that crashed
              before the agent started.
            </p>
          ) : null}
        </dl>
      </EmptyState>
    </Panel>
  );
}

function PathRow({
  label,
  path,
  note,
}: {
  label: string;
  path: string | null;
  note?: string;
}) {
  if (path === null) return null;

  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-faint">{label}</dt>
      <dd className="break-path mt-0.5 font-mono text-xs text-muted">
        {path}
        {note ? <span className="ml-2 text-faint">({note})</span> : null}
      </dd>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Raw
// ---------------------------------------------------------------------------

/**
 * The escape hatch. The corpus drifts, so every panel above is a lossy projection of
 * files that may carry fields nobody has modelled yet — this tab guarantees those are
 * still reachable without leaving the app.
 */
function RawTab({ archive, trial }: { archive: ArtifactArchive; trial: Trial }) {
  const resultPath = `${trial.basePath}result.json`;
  const result = useArchiveText(archive, resultPath);
  const log = useArchiveText(archive, trial.trialLogPath);

  return (
    <div className="space-y-4">
      <Panel
        title="result.json"
        description={resultPath}
      >
        <div className="p-4">
          {result.status === 'loading' ? (
            <p className="text-xs text-faint">Reading {resultPath}…</p>
          ) : result.status === 'error' ? (
            <LoadError path={resultPath} message={result.error} />
          ) : result.text === null ? (
            <p className="text-xs text-faint">
              This trial directory has no <code className="font-mono">result.json</code>.
            </p>
          ) : (
            <PreformattedText text={prettyJson(result.text)} maxHeight="40rem" />
          )}
        </div>
      </Panel>

      {trial.trialLogPath !== null ? (
        <Panel title="trial.log" description={trial.trialLogPath}>
          <div className="px-4 py-3">
            {log.status === 'loading' ? (
              <p className="text-xs text-faint">Reading {trial.trialLogPath}…</p>
            ) : log.status === 'error' ? (
              <LoadError path={trial.trialLogPath} message={log.error} />
            ) : log.text === null || log.text.trim() === '' ? (
              <p className="text-xs text-faint">The log is present but empty — 0 bytes.</p>
            ) : (
              <details>
                <summary className="cursor-pointer text-xs font-medium text-muted">
                  Show the harness log ({log.text.length.toLocaleString('en-US')} chars)
                </summary>
                <div className="mt-2">
                  <PreformattedText text={log.text} maxHeight="40rem" />
                </div>
              </details>
            )}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

/** Re-indent for reading; a file we cannot parse is shown verbatim rather than hidden. */
function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

// ---------------------------------------------------------------------------
// Archive reads
// ---------------------------------------------------------------------------

interface TextState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  text: string | null;
  error: string;
}

/**
 * Read one archive entry.
 *
 * The `cancelled` flag is load-bearing: switching trials or tabs while a read is in
 * flight would otherwise resolve into an unmounted component, or — worse — paint the
 * previous trial's file under the new trial's header.
 */
const IDLE: TextState = { status: 'idle', text: null, error: '' };
const LOADING: TextState = { status: 'loading', text: null, error: '' };

function useArchiveText(archive: ArtifactArchive, path: string | null): TextState {
  // The result is stored WITH the path it came from, so a stale read can never be
  // painted under a new path: anything that does not match the current path reads as
  // still-loading rather than as the previous trial's file.
  const [loaded, setLoaded] = useState<{ path: string; state: TextState } | null>(null);

  useEffect(() => {
    if (path === null) return;

    let cancelled = false;

    archive
      .textOrNull(path)
      .then((text) => {
        if (!cancelled) setLoaded({ path, state: { status: 'ready', text, error: '' } });
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setLoaded({
          path,
          state: {
            status: 'error',
            text: null,
            error: cause instanceof Error ? cause.message : String(cause),
          },
        });
      });

    return () => {
      cancelled = true;
    };
  }, [archive, path]);

  if (path === null) return IDLE;
  return loaded !== null && loaded.path === path ? loaded.state : LOADING;
}

function Loading({ what, path }: { what: string; path: string }) {
  return (
    <EmptyState title={`Reading ${what}…`} detail={<span className="font-mono">{path}</span>} />
  );
}

function LoadError({ path, message }: { path: string | null; message: string }) {
  return (
    <div className="rounded-md border border-border-subtle bg-surface-sunken px-3 py-2">
      <p className="text-xs text-muted">
        Could not read <span className="font-mono">{path ?? ABSENT}</span> from the archive.
      </p>
      <p className="break-path mt-1 font-mono text-xs text-faint">{message}</p>
    </div>
  );
}
