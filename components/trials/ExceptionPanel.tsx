'use client';

import { useMemo } from 'react';

import { ABSENT, formatTimestamp } from '../../lib/ui/format';
import { Badge, Panel, PreformattedText, SectionLabel } from '../ui/primitives';
import type { ExceptionInfo } from '../../lib/domain/types';

/**
 * The recorded exception for a trial.
 *
 * WHY this panel never states an outcome: an exception is ORTHOGONAL to the trial's
 * status. A trial can carry an `ApiRateLimitError` here and still have been fully
 * verified with a real reward — the harness recorded the incident, verification ran
 * anyway. So this panel reports only what happened; the status badge in the header is
 * the sole authority on how the trial ended.
 */
export function ExceptionPanel({
  exception,
  rawText,
}: {
  exception: ExceptionInfo;
  rawText: string | null;
}) {
  const traceback = exception.traceback;
  const split = useMemo(() => splitStdout(traceback), [traceback]);

  // The raw file and the structured traceback are usually byte-identical; offering both
  // only helps when they actually differ.
  const rawDiffers =
    rawText !== null && rawText.trim() !== '' && rawText.trim() !== (traceback ?? '').trim();

  return (
    <div className="space-y-4">
      <Panel title="Exception">
        <div className="space-y-4 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="caution" glyph="⚡" title="The exception type recorded by the harness.">
              {exception.type}
            </Badge>
            <span className="text-xs text-faint">
              {exception.occurredAt ? formatTimestamp(exception.occurredAt) : 'no timestamp recorded'}
            </span>
          </div>

          <div>
            <SectionLabel>Message</SectionLabel>
            <ExceptionMessage text={exception.message} />
          </div>

          {/*
           * Some tracebacks inline a `stdout:` block carrying the entire task prompt —
           * tens of kilobytes that bury the one line that explains the crash. The last
           * non-empty line before that block is almost always that line, so it is lifted
           * out here and the payload is collapsed below.
           */}
          {split.oneLine ? (
            <div>
              <SectionLabel>Most likely cause</SectionLabel>
              <p className="break-path mt-1 font-mono text-xs leading-relaxed text-foreground">
                {split.oneLine}
              </p>
            </div>
          ) : null}
        </div>
      </Panel>

      <Panel
        title="Traceback"
        description={
          split.stdout !== null
            ? 'The captured stdout block is split out below so the traceback stays readable.'
            : undefined
        }
      >
        <div className="space-y-3 p-4">
          {traceback === null ? (
            <p className="text-xs text-faint">
              No traceback was recorded — only the type and message above.
            </p>
          ) : (
            <PreformattedText text={split.head} />
          )}

          {split.stdout !== null ? (
            <details>
              <summary className="cursor-pointer text-xs font-medium text-muted">
                Show the captured stdout block ({split.stdout.length.toLocaleString('en-US')} chars)
              </summary>
              <div className="mt-2">
                <PreformattedText text={split.stdout} />
              </div>
            </details>
          ) : null}
        </div>
      </Panel>

      {rawDiffers ? (
        <Panel
          title="Raw exception.txt"
          description={`Verbatim file contents, which differ from the structured traceback above.${
            exception.rawTextPath ? ` (${exception.rawTextPath})` : ''
          }`}
        >
          <div className="px-4 py-3">
            <details>
              <summary className="cursor-pointer text-xs font-medium text-muted">
                Show the raw file
              </summary>
              <div className="mt-2">
                <PreformattedText text={rawText ?? ''} />
              </div>
            </details>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

interface SplitTraceback {
  /** Everything before the `stdout:` line, or the whole text when there is none. */
  head: string;
  /** The `stdout:` line and everything after it, or `null`. */
  stdout: string | null;
  /** Last non-empty line of {@link head} — the useful one-liner. */
  oneLine: string | null;
}

/** Split a traceback at the first line that starts a `stdout:` capture block. */
function splitStdout(text: string | null): SplitTraceback {
  if (text === null) return { head: '', stdout: null, oneLine: null };

  const lines = text.split('\n');
  const index = lines.findIndex((line) => line.trimStart().startsWith('stdout:'));
  if (index === -1) return { head: text, stdout: null, oneLine: null };

  const head = lines.slice(0, index).join('\n');
  const lastMeaningful = lines
    .slice(0, index)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .pop();

  return {
    head,
    stdout: lines.slice(index).join('\n'),
    oneLine: lastMeaningful ?? null,
  };
}

/** Longer than this and the message is almost certainly carrying an inlined prompt. */
const MESSAGE_CLAMP = 600;

/**
 * The exception message, clamped.
 *
 * Most messages are a single useful line. But an agent-execution failure records the
 * whole failing command — which for these harnesses means the entire task prompt,
 * inlined — so the message can run to tens of kilobytes. The part that explains the
 * crash is always at the front, so we show the head and put the rest behind a
 * disclosure instead of making the reader scroll past a prompt to reach the next panel.
 */
function ExceptionMessage({ text }: { text: string }) {
  const message = text.trim();
  if (message === '') {
    return <p className="mt-1 text-sm text-faint">{ABSENT}</p>;
  }

  if (message.length <= MESSAGE_CLAMP) {
    return (
      <p className="break-path mt-1 text-sm leading-relaxed text-foreground">{message}</p>
    );
  }

  return (
    <div className="mt-1">
      <p className="break-path text-sm leading-relaxed text-foreground">
        {message.slice(0, MESSAGE_CLAMP).trimEnd()}…
      </p>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs text-muted hover:text-foreground">
          Show the full message ({message.length.toLocaleString('en-US')} characters)
        </summary>
        <div className="mt-2">
          <PreformattedText text={message} maxHeight="24rem" />
        </div>
      </details>
    </div>
  );
}
