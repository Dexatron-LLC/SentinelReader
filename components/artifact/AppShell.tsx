'use client';

import { useEffect } from 'react';

import { useArchive } from '../../hooks/useArchive';
import { rememberArchiveName, useViewState, type ViewName } from '../../hooks/useViewState';
import { formatBytes } from '../../lib/ui/format';
import { ArchiveSwitcher, DropZone } from './DropZone';
import { ArtifactWorkspace } from './ArtifactWorkspace';
import { ThemeToggle } from './ThemeToggle';

export function AppShell() {
  const { active, archives } = useArchive();

  // Remember which file was open so the drop zone can name it after a refresh.
  useEffect(() => {
    if (active) rememberArchiveName(active.artifact.fileName);
  }, [active]);

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-border-subtle bg-surface/85 px-4 py-2 backdrop-blur">
        <span className="shrink-0 text-sm font-semibold tracking-tight text-foreground">
          Sentinel<span className="text-faint">Reader</span>
        </span>

        {archives.length > 0 ? (
          <>
            <span aria-hidden="true" className="text-border-strong">
              /
            </span>
            <ArchiveSwitcher />
          </>
        ) : (
          <span className="flex-1" />
        )}

        <div className="flex shrink-0 items-center gap-2">
          {archives.length > 0 ? <DropZone compact /> : null}
          <ThemeToggle />
        </div>
      </header>

      {active ? (
        <ArtifactWorkspace key={active.key} loaded={active} />
      ) : (
        <DropZone />
      )}

      {active ? (
        <footer className="border-t border-border-subtle px-4 py-2 text-xs text-faint">
          <span className="font-mono">{active.artifact.fileName}</span>
          <span className="mx-2">·</span>
          {formatBytes(active.artifact.fileSize)}
          <span className="mx-2">·</span>
          {active.archive.entries().length} entries
        </footer>
      ) : null}
    </div>
  );
}

export const VIEW_LABELS: Readonly<Record<ViewName, string>> = {
  triage: 'Verdict',
  judge: 'Judge',
  agents: 'Agents',
  tests: 'Tests',
  trials: 'Trials',
  trial: 'Trial',
  files: 'Files',
  diagnostics: 'Diagnostics',
};

/**
 * Left rail. Views whose data is absent from this archive are disabled rather than
 * hidden, so the reader can tell "this archive has no judge report" apart from "this
 * app has no judge view".
 */
export function ViewRail({
  available,
  counts,
}: {
  available: Partial<Record<ViewName, boolean>>;
  counts?: Partial<Record<ViewName, number>>;
}) {
  const { view, navigate } = useViewState();

  const items: ViewName[] = [
    'triage',
    'judge',
    'agents',
    'tests',
    'trials',
    'files',
    'diagnostics',
  ];

  return (
    <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-border-subtle px-4 py-1.5">
      {items.map((item) => {
        const enabled = available[item] !== false;
        const isActive = view === item || (view === 'trial' && item === 'trials');
        const count = counts?.[item];

        return (
          <button
            key={item}
            type="button"
            disabled={!enabled}
            onClick={() => navigate({ view: item, trial: null, tab: undefined })}
            title={enabled ? undefined : 'Not present in this archive'}
            className={`shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
              isActive
                ? 'bg-surface-sunken text-foreground'
                : enabled
                  ? 'text-muted hover:bg-surface-sunken hover:text-foreground'
                  : 'cursor-not-allowed text-faint/50'
            }`}
          >
            {VIEW_LABELS[item]}
            {count !== undefined && count > 0 ? (
              <span className="ml-1.5 tnum text-faint">{count}</span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
