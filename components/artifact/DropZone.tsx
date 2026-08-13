'use client';

import {
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
} from 'react';

import { useArchive } from '../../hooks/useArchive';
import { readRememberedArchiveName } from '../../hooks/useViewState';
import { formatBytes } from '../../lib/ui/format';
import { Button } from '../ui/primitives';

/**
 * The way archives get in.
 *
 * Everything is read in the browser — there is no upload. The dropped `File` stays
 * disk-backed and the reader slices out only the entries it needs, so a 48 MB archive
 * costs about 3 MB of memory to index.
 */
export function DropZone({ compact = false }: { compact?: boolean }) {
  const { load, status, error, loadingName, clearError, archives } = useArchive();
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const accept = useCallback(
    (files: FileList | null) => {
      const file = files?.[0];
      if (file) void load(file);
    },
    [load],
  );

  const onDrop = useCallback(
    (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      setDragging(false);
      accept(event.dataTransfer.files);
    },
    [accept],
  );

  const onDragOver = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(true);
  }, []);

  const busy = status === 'loading';

  // Called before the early return below — hooks must run in the same order on every
  // render, and the compact variant returns before reaching the full drop zone.
  const remembered = useRememberedArchiveName(archives.length === 0);

  if (compact) {
    return (
      <>
        <Button onClick={() => inputRef.current?.click()} disabled={busy}>
          {busy ? 'Reading…' : '+ Open archive'}
        </Button>
        <FilePicker ref={inputRef} onPick={accept} />
      </>
    );
  }

  return (
    <div
      onDrop={onDrop}
      onDragOver={onDragOver}
      onDragLeave={() => setDragging(false)}
      className={`flex flex-1 flex-col items-center justify-center px-6 py-16 transition-colors ${
        dragging ? 'bg-accent/5' : ''
      }`}
    >
      <div
        className={`flex w-full max-w-xl flex-col items-center gap-5 rounded-xl border-2 border-dashed px-8 py-14 text-center transition-colors ${
          dragging ? 'border-accent bg-accent/5' : 'border-border-strong'
        }`}
      >
        <div className="space-y-2">
          <h1 className="text-lg font-semibold text-foreground">
            Drop a Sentinel log artifact
          </h1>
          <p className="mx-auto max-w-md text-sm leading-relaxed text-muted">
            A <code className="rounded bg-surface-sunken px-1 py-0.5 font-mono text-xs">
              logs_artifact
            </code>{' '}
            zip from the review pipeline — the rubric judge&rsquo;s verdict, the
            difficulty screen, and every agent trial inside it.
          </p>
        </div>

        <Button onClick={() => inputRef.current?.click()} variant="solid" disabled={busy}>
          {busy ? `Reading ${loadingName ?? 'archive'}…` : 'Choose a file'}
        </Button>
        <FilePicker ref={inputRef} onPick={accept} />

        <p className="text-xs text-faint">
          Read entirely in your browser. Nothing is uploaded.
        </p>

        {remembered ? (
          <p className="rounded-md bg-surface-sunken px-3 py-2 text-xs text-muted">
            Drop <span className="font-mono">{remembered}</span> again to restore your
            previous view.
          </p>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-6 flex max-w-xl items-start gap-3 rounded-lg border border-rose-500/30 bg-rose-500/5 px-4 py-3"
        >
          <span aria-hidden="true" className="text-sm text-rose-500">
            ✕
          </span>
          <div className="min-w-0 flex-1 space-y-2">
            <p className="break-path text-xs leading-relaxed text-rose-700 dark:text-rose-300">
              {error}
            </p>
            <Button onClick={clearError}>Dismiss</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The name of the archive open before the last refresh, if any.
 *
 * `sessionStorage` is not available during the prerender, so reading it in render
 * would make the server markup ("no hint") disagree with the first client render
 * ("here is your hint") — a hydration mismatch. Reading it as an external store gives
 * the prerender an explicit `null` snapshot and resolves the real value after
 * hydration, with no effect and no cascading render.
 */
function useRememberedArchiveName(enabled: boolean): string | null {
  const name = useSyncExternalStore(
    subscribeNothing,
    readRememberedArchiveName,
    getNullSnapshot,
  );
  return enabled ? name : null;
}

/** Nothing mutates it while the drop zone is mounted. */
function subscribeNothing(): () => void {
  return () => {};
}

function getNullSnapshot(): null {
  return null;
}

function FilePicker({
  ref,
  onPick,
}: {
  ref: React.RefObject<HTMLInputElement | null>;
  onPick: (files: FileList | null) => void;
}) {
  return (
    <input
      ref={ref}
      type="file"
      accept=".zip,application/zip"
      className="hidden"
      onChange={(event) => {
        onPick(event.target.files);
        // Reset so re-picking the same file still fires a change event — the common
        // case after the file has been edited or the view was lost to a refresh.
        event.target.value = '';
      }}
    />
  );
}

/** Header slot: the loaded-archive switcher plus a compact open button. */
export function ArchiveSwitcher() {
  const { archives, activeKey, select, close } = useArchive();

  if (archives.length === 0) return null;

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
      {archives.map((entry) => {
        const isActive = entry.key === activeKey;
        return (
          <div
            key={entry.key}
            className={`group flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors ${
              isActive
                ? 'border-accent/40 bg-accent/10 text-accent'
                : 'border-border-subtle text-muted hover:bg-surface-sunken'
            }`}
          >
            <button
              type="button"
              onClick={() => select(entry.key)}
              className="max-w-[16rem] truncate font-medium"
              title={`${entry.artifact.fileName} — ${formatBytes(entry.artifact.fileSize)}`}
            >
              {entry.artifact.fileName}
            </button>
            <button
              type="button"
              onClick={() => close(entry.key)}
              aria-label={`Close ${entry.artifact.fileName}`}
              className="opacity-0 transition-opacity group-hover:opacity-60 hover:!opacity-100"
            >
              ✕
            </button>
          </div>
        );
      })}
    </div>
  );
}
