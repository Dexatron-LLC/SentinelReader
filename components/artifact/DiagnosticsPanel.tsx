'use client';

import { describeFamily } from '../../lib/domain/family';
import { formatBytes, formatTimestamp, pluralize } from '../../lib/ui/format';
import { severityAppearance, toneText } from '../../lib/ui/verdict';
import { Badge, EmptyState, MetaChip, Panel, PreformattedText } from '../ui/primitives';
import type { Artifact, Capabilities, Diagnostic } from '../../lib/domain/types';

/**
 * The escape hatch: everything the reader would otherwise have to open the zip to see.
 *
 * Dense register, and deliberately unfiltered — unlike the triage dashboard, which shows
 * only warn+error, this lists every diagnostic including informational notes, because
 * the question here is "what did the reader actually do with my archive?"
 */
export function DiagnosticsPanel({ artifact }: { artifact: Artifact }) {
  return (
    <div className="space-y-6">
      <ArchiveHeader artifact={artifact} />
      <DiagnosticsList diagnostics={artifact.diagnostics} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Header block
// ---------------------------------------------------------------------------

function ArchiveHeader({ artifact }: { artifact: Artifact }) {
  const rows: readonly { label: string; value: string }[] = [
    { label: 'Archive shape', value: `${describeFamily(artifact.family)} (family ${artifact.family})` },
    // '' is a legitimate trial root — the archive root itself. Say so, rather than
    // rendering an empty cell that reads as missing data.
    { label: 'Trial root', value: artifact.trialRoot === '' ? '(archive root)' : artifact.trialRoot },
    { label: 'Indexed at', value: formatTimestamp(artifact.builtAt) },
  ];

  return (
    <Panel
      title={artifact.fileName}
      description="How this archive was classified and what the reader found in it."
      actions={
        <div className="flex flex-wrap items-center gap-3">
          <MetaChip label="size" value={formatBytes(artifact.fileSize)} />
          <MetaChip label="trials" value={artifact.trials.length} />
        </div>
      }
    >
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 px-4 py-4 sm:grid-cols-3">
        {rows.map((row) => (
          <div key={row.label} className="min-w-0">
            <dt className="text-xs font-medium uppercase tracking-wide text-faint">
              {row.label}
            </dt>
            <dd className="break-path mt-0.5 font-mono text-xs text-foreground">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>

      <div className="border-t border-border-subtle px-4 py-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-faint">
          Capabilities
        </h3>
        <p className="mt-1 text-xs text-muted">
          Derived from the entry-name list alone. Views branch on these, never on the
          family letter.
        </p>
        <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {CAPABILITY_ROWS.map((row) => (
            <CapabilityChip
              key={row.key}
              label={row.label}
              enabled={artifact.capabilities[row.key]}
            />
          ))}
        </ul>
      </div>
    </Panel>
  );
}

const CAPABILITY_ROWS: readonly { key: keyof Capabilities; label: string }[] = [
  { key: 'hasGateSummary', label: 'Review-gate summary' },
  { key: 'hasScreenSummary', label: 'Difficulty-screen summary' },
  { key: 'hasJudge', label: 'Judge report' },
  { key: 'hasAnalysis', label: 'Post-hoc analysis' },
  { key: 'hasSolveTrials', label: 'Solve trials' },
  { key: 'hasValidationTrials', label: 'Validation trials' },
  { key: 'hasTrajectories', label: 'Agent trajectories' },
  { key: 'hasVerifiers', label: 'Verifier output' },
];

function CapabilityChip({ label, enabled }: { label: string; enabled: boolean }) {
  return (
    <li className="flex items-center gap-2 rounded-md border border-border-subtle bg-surface-sunken px-2.5 py-1.5">
      <span
        aria-hidden="true"
        className={`text-xs ${enabled ? toneText('positive') : toneText('neutral')}`}
      >
        {enabled ? '✓' : '✗'}
      </span>
      <span className="min-w-0 truncate text-xs text-muted">{label}</span>
      <span className="sr-only">{enabled ? 'present' : 'absent'}</span>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Diagnostics
// ---------------------------------------------------------------------------

function DiagnosticsList({ diagnostics }: { diagnostics: readonly Diagnostic[] }) {
  if (diagnostics.length === 0) {
    return (
      <Panel title="Diagnostics">
        <EmptyState
          title="No inconsistencies were found"
          detail="Every source in this archive agreed, and nothing had to be guessed at."
        />
      </Panel>
    );
  }

  return (
    <Panel
      title="Diagnostics"
      description={`${pluralize(diagnostics.length, 'note')}, all severities.`}
    >
      <ul className="divide-y divide-border-subtle">
        {diagnostics.map((diagnostic, index) => {
          const appearance = severityAppearance(diagnostic.severity);
          return (
            <li key={`${diagnostic.code}-${index}`} className="px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={appearance.tone} glyph={appearance.glyph}>
                  {appearance.label}
                </Badge>
                <code className="break-path font-mono text-xs text-faint">
                  {diagnostic.code}
                </code>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-foreground">
                {diagnostic.message}
              </p>
              {diagnostic.detail !== undefined && diagnostic.detail !== null ? (
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs font-medium text-muted">
                    Detail
                  </summary>
                  <div className="mt-2">
                    <PreformattedText
                      text={stringifyDetail(diagnostic.detail)}
                      maxHeight="16rem"
                    />
                  </div>
                </details>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Panel>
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
