'use client';

import { useMemo } from 'react';

import type { LoadedArchive } from '../../hooks/useArchive';
import { useViewState, type ViewName } from '../../hooks/useViewState';
import { EmptyState } from '../ui/primitives';
import { ViewRail } from './AppShell';
import { TriageDashboard } from './TriageDashboard';
import { DiagnosticsPanel } from './DiagnosticsPanel';
import { FileBrowser } from './FileBrowser';
import { JudgeRubric } from '../judge/JudgeRubric';
import { AgentsPanel } from '../trials/AgentsPanel';
import { TestsMatrix } from '../trials/TestsMatrix';
import { TrialTable } from '../trials/TrialTable';
import { TrialDetail } from '../trials/TrialDetail';

/**
 * View router for one loaded archive.
 *
 * Which views are AVAILABLE is derived from the artifact's capabilities, not its
 * family — so an archive shape nobody has seen yet still shows whatever it does
 * contain rather than falling through to a blank screen.
 */
export function ArtifactWorkspace({ loaded }: { loaded: LoadedArchive }) {
  const { artifact, archive } = loaded;
  const { view, trial } = useViewState();

  const available = useMemo<Partial<Record<ViewName, boolean>>>(
    () => ({
      triage: true,
      judge: artifact.judge !== null,
      agents: (artifact.screen?.agents.length ?? 0) > 0,
      tests: (artifact.screen?.tests.length ?? 0) > 0,
      trials: artifact.trials.length > 0,
      files: true,
      diagnostics: true,
    }),
    [artifact],
  );

  const counts = useMemo<Partial<Record<ViewName, number>>>(
    () => ({
      trials: artifact.trials.length,
      tests: artifact.screen?.tests.length ?? 0,
      agents: artifact.screen?.agents.length ?? 0,
      diagnostics: artifact.diagnostics.length,
    }),
    [artifact],
  );

  return (
    <div className="flex flex-1 flex-col">
      <ViewRail available={available} counts={counts} />
      <main className="flex-1 px-4 py-5">
        <div className="mx-auto w-full max-w-6xl">
          {renderView()}
        </div>
      </main>
    </div>
  );

  function renderView() {
    switch (view) {
      case 'judge':
        return artifact.judge ? (
          <JudgeRubric judge={artifact.judge} />
        ) : (
          <NotInArchive what="judge report" />
        );

      case 'agents':
        return artifact.screen ? (
          <AgentsPanel screen={artifact.screen} trials={artifact.trials} />
        ) : (
          <NotInArchive what="difficulty screen" />
        );

      case 'tests':
        return artifact.screen ? (
          <TestsMatrix screen={artifact.screen} />
        ) : (
          <NotInArchive what="difficulty screen" />
        );

      case 'trials':
        return <TrialTable artifact={artifact} />;

      case 'trial': {
        const found = trial ? artifact.trialsByDirId.get(trial as never) : undefined;
        return found ? (
          <TrialDetail artifact={artifact} archive={archive} trial={found} />
        ) : (
          <EmptyState
            title="No such trial in this archive"
            detail={
              trial
                ? `“${trial}” is not one of this archive’s ${artifact.trials.length} trial directories.`
                : undefined
            }
          />
        );
      }

      case 'files':
        return <FileBrowser archive={archive} />;

      case 'diagnostics':
        return <DiagnosticsPanel artifact={artifact} />;

      default:
        return <TriageDashboard artifact={artifact} />;
    }
  }
}

/**
 * Half the corpus is missing half the data by design — a judge-only archive has no
 * trials, a validation stub has no summary. Say which, rather than showing an empty
 * table that reads as a bug.
 */
function NotInArchive({ what }: { what: string }) {
  return (
    <EmptyState
      title={`This archive has no ${what}`}
      detail="That stage either never ran or predates this part of the pipeline. The Files view shows exactly what the archive does contain."
    />
  );
}
