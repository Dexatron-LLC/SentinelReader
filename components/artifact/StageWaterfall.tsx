'use client';

import { humanizeSlug } from '../../lib/ui/format';
import { stageAppearance, toneFill, toneText } from '../../lib/ui/verdict';
import { Badge, EmptyState, Panel } from '../ui/primitives';
import type { StageName, StageStatus } from '../../lib/domain/types';

/**
 * The pipeline strip: which stages ran, in order, and where it stopped.
 *
 * WHY the neutral treatment matters: a stage with `ran: false` is NOT a failure. The
 * difficulty screen not running because the judge blocked first is the pipeline working
 * as designed — colouring it red would invent a second problem that never happened.
 * `stageAppearance` already returns `neutral` for that case, so this component only
 * renders the tone it is given and never substitutes one of its own.
 */
export function StageWaterfall({
  stages,
  blockingStage,
}: {
  stages: readonly StageStatus[];
  blockingStage: StageName | null;
}) {
  return (
    <Panel
      title="Pipeline"
      description="Stages in the order the harness runs them."
    >
      {stages.length === 0 ? (
        <EmptyState
          title="No pipeline stages recorded"
          detail="Neither a review gate nor a difficulty screen left a stage record in this archive."
        />
      ) : (
        <ol className="flex flex-col items-stretch gap-0 p-4 sm:flex-row sm:items-start">
          {stages.map((stage, index) => (
            <li
              key={`${stage.name}-${index}`}
              className="flex min-w-0 flex-col sm:flex-1 sm:flex-row sm:items-stretch"
            >
              <StageCard stage={stage} blocked={stage.name === blockingStage} />
              {index < stages.length - 1 ? <Connector /> : null}
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function StageCard({ stage, blocked }: { stage: StageStatus; blocked: boolean }) {
  const appearance = stageAppearance(stage);

  return (
    <div
      className={`min-w-0 flex-1 rounded-lg border px-3 py-3 ${
        blocked ? 'border-border-strong bg-surface-sunken' : 'border-border-subtle'
      }`}
    >
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className={`size-2 shrink-0 rounded-full ${toneFill(appearance.tone)}`}
        />
        <span className="min-w-0 truncate text-sm font-medium text-foreground">
          {stageLabel(stage.name)}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Badge tone={appearance.tone} glyph={appearance.glyph} title={appearance.hint}>
          {appearance.label}
        </Badge>
        {blocked ? (
          <Badge tone="negative" glyph="■" title="The pipeline stopped at this stage.">
            Blocked here
          </Badge>
        ) : null}
      </div>

      {stage.displayMessage ? (
        <p className="break-path mt-2 text-xs leading-relaxed text-muted">
          {stage.displayMessage}
        </p>
      ) : null}

      {!stage.ran ? (
        <p className={`mt-2 text-xs ${toneText('neutral')}`}>
          This stage never executed — not a failure.
        </p>
      ) : null}
    </div>
  );
}

/** Thin rule + arrow so the strip reads as a pipeline rather than a list of cards. */
function Connector() {
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center self-center text-faint"
    >
      <span className="hidden sm:flex sm:items-center sm:px-2">
        <span className="block h-px w-6 bg-border-strong" />
        <span className="-ml-1 text-xs leading-none">▸</span>
      </span>
      <span className="flex flex-col items-center py-1 sm:hidden">
        <span className="block h-4 w-px bg-border-strong" />
        <span className="-mt-1 text-xs leading-none">▾</span>
      </span>
    </span>
  );
}

const STAGE_LABELS: Readonly<Record<string, string>> = {
  judge: 'Agentic judge',
  difficulty_screen: 'Difficulty screen',
};

function stageLabel(name: StageName): string {
  return STAGE_LABELS[name] ?? humanizeSlug(name);
}
