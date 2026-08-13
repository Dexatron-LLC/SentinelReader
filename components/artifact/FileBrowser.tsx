'use client';

/**
 * The escape hatch: every byte in the archive, reachable.
 *
 * The typed views model what we understand. This view exists so that what they do not
 * model is still one click away — a new harness field, an unrecognized log, a family
 * nobody has parsed yet. If the app can read the zip, it can show you this.
 */

import { useEffect, useMemo, useRef, useState } from 'react';

import type { ArtifactArchive } from '../../lib/zip/archive';
import type { ZipEntry } from '../../lib/zip/central-directory';
import { formatBytes, formatTimestamp, pluralize } from '../../lib/ui/format';
import { toneText } from '../../lib/ui/verdict';
import {
  Badge,
  Button,
  EmptyState,
  MetaChip,
  Panel,
  PreformattedText,
  SectionLabel,
} from '../ui/primitives';

/**
 * Above this, a click alone will not inflate the entry.
 *
 * WHY: the corpus carries single entries up to ~3.7 MB (agent trajectories), and the
 * whole archive layer is built to inflate lazily — nothing is decompressed until a path
 * is actually asked for. Loading a multi-megabyte transcript because a cursor landed on
 * a filename would throw that away, and hand the browser a 3 MB string to lay out as
 * monospace text. So past this size the reader states the intent explicitly.
 */
const LARGE_ENTRY_BYTES = 512 * 1024;

interface DirNode {
  name: string;
  path: string;
  dirs: Map<string, DirNode>;
  files: ZipEntry[];
}

/** Every result carries the path it belongs to, so a stale one is discardable by value. */
type FileResult =
  | { path: string; kind: 'text'; text: string }
  /** The entry vanished between listing and read. */
  | { path: string; kind: 'missing' }
  | { path: string; kind: 'error'; message: string };

export function FileBrowser({ archive }: { archive: ArtifactArchive }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<ZipEntry | null>(null);
  const [confirmedPath, setConfirmedPath] = useState<string | null>(null);
  const [result, setResult] = useState<FileResult | null>(null);

  /** The path the UI currently wants. Any resolution for another path is stale. */
  const requestedRef = useRef<string | null>(null);

  // Directory entries are skipped: these archives contain ZERO of them, so the folder
  // structure below is synthesized from the '/'-separated names alone. Filtering them
  // out anyway keeps a differently-written zip from listing empty phantom folders.
  const allFiles = useMemo(
    () => archive.entries().filter((entry) => !entry.isDirectory),
    [archive],
  );

  const totalBytes = useMemo(
    () => allFiles.reduce((sum, entry) => sum + entry.uncompressedSize, 0),
    [allFiles],
  );

  const needle = query.trim().toLowerCase();
  const matches = useMemo(
    () =>
      needle.length === 0
        ? allFiles
        : allFiles.filter((entry) => entry.name.toLowerCase().includes(needle)),
    [allFiles, needle],
  );

  const tree = useMemo(() => buildTree(matches), [matches]);

  const needsConfirmation =
    selected !== null &&
    selected.uncompressedSize > LARGE_ENTRY_BYTES &&
    confirmedPath !== selected.name;

  useEffect(() => {
    if (selected === null || needsConfirmation) {
      requestedRef.current = null;
      return;
    }

    const path = selected.name;
    let cancelled = false;
    requestedRef.current = path;

    archive
      .textOrNull(path)
      .then((text) => {
        // Two guards, deliberately both: `cancelled` covers unmount and effect re-run,
        // and the ref covers a rapid second click whose effect started before this one
        // resolved. Without them a slow 3 MB read can land on top of a fast small one.
        if (cancelled || requestedRef.current !== path) return;
        setResult(text === null ? { path, kind: 'missing' } : { path, kind: 'text', text });
      })
      .catch((cause: unknown) => {
        if (cancelled || requestedRef.current !== path) return;
        setResult({
          path,
          kind: 'error',
          message: cause instanceof Error ? cause.message : String(cause),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [archive, selected, needsConfirmation]);

  // Staleness is DERIVED, never cleared: a result whose path is not the selected one is
  // simply not rendered, so switching files can never flash the previous file's bytes.
  const current =
    selected !== null && result !== null && result.path === selected.name ? result : null;
  const loading = selected !== null && !needsConfirmation && current === null;

  const body = useMemo(() => {
    if (current === null || current.kind !== 'text') return null;
    if (!current.path.endsWith('.json')) return current.text;
    // Malformed JSON is data, not a crash — show it verbatim and say so.
    try {
      return JSON.stringify(JSON.parse(current.text) as unknown, null, 2);
    } catch {
      return current.text;
    }
  }, [current]);

  const jsonFellBack =
    current !== null &&
    current.kind === 'text' &&
    current.path.endsWith('.json') &&
    body === current.text;

  return (
    <div className="space-y-4">
      <Panel
        title="Files"
        description="Everything in the archive, straight from the central directory. Nothing is decompressed until you open it."
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-border-subtle px-4 py-3">
          <MetaChip label="Entries" value={allFiles.length.toLocaleString('en-US')} />
          <MetaChip label="Uncompressed" value={formatBytes(totalBytes)} />
          <MetaChip label="Archive" value={formatBytes(archive.fileSize)} />
          {needle.length > 0 ? (
            <MetaChip label="Matching" value={matches.length.toLocaleString('en-US')} />
          ) : null}
        </div>

        <div className="px-4 py-3">
          <label className="block">
            <span className="sr-only">Filter by path</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter by path…"
              className="w-full rounded-md border border-border-subtle bg-surface-sunken px-2.5 py-1.5 font-mono text-xs text-foreground placeholder:text-faint"
            />
          </label>
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <Panel title="Tree" className="min-w-0">
          <div className="max-h-[38rem] overflow-auto px-2 py-2">
            {matches.length === 0 ? (
              <EmptyState
                title="No entry matches this filter"
                detail={`The archive holds ${pluralize(allFiles.length, 'entry', 'entries')}; none of their paths contain that text.`}
              />
            ) : (
              <TreeLevel
                node={tree}
                depth={0}
                forceOpen={needle.length > 0}
                selectedPath={selected?.name ?? null}
                onSelect={(entry) => {
                  setSelected(entry);
                  setConfirmedPath(null);
                }}
              />
            )}
          </div>
        </Panel>

        <Panel
          title={selected ? 'Contents' : 'No file selected'}
          description={selected ? undefined : 'Pick a file from the tree to read it.'}
          className="min-w-0"
        >
          <div className="min-w-0 p-4">
            {selected === null ? (
              <EmptyState
                title="Nothing open"
                detail="Every entry above is readable, including the ones the typed views do not model."
              />
            ) : (
              <div className="min-w-0 space-y-3">
                <div className="min-w-0">
                  <p className="break-path font-mono text-xs text-foreground">{selected.name}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <MetaChip label="Size" value={formatBytes(selected.uncompressedSize)} />
                    <MetaChip label="Compressed" value={formatBytes(selected.compressedSize)} />
                    <MetaChip
                      label="Modified"
                      value={formatTimestamp(new Date(selected.lastModified))}
                    />
                  </div>
                </div>

                {needsConfirmation ? (
                  <LargeEntryGate
                    entry={selected}
                    onConfirm={() => setConfirmedPath(selected.name)}
                  />
                ) : loading ? (
                  <p className="text-xs text-faint">Inflating…</p>
                ) : current === null ? null : current.kind === 'error' ? (
                  <div className="space-y-2">
                    <Badge tone="negative" glyph="✕">
                      Could not read this entry
                    </Badge>
                    <PreformattedText text={current.message} maxHeight="12rem" />
                  </div>
                ) : current.kind === 'missing' ? (
                  <p className={`text-xs ${toneText('caution')}`}>
                    This entry is no longer in the archive.
                  </p>
                ) : current.text.length === 0 ? (
                  <p className="text-xs text-faint">This entry is empty (0 bytes).</p>
                ) : (
                  <div className="space-y-2">
                    {jsonFellBack ? (
                      <Badge tone="caution" glyph="!" title="Shown verbatim.">
                        Not valid JSON despite the .json extension
                      </Badge>
                    ) : null}
                    <PreformattedText text={body ?? current.text} maxHeight="34rem" />
                  </div>
                )}
              </div>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Large-entry gate
// ---------------------------------------------------------------------------

function LargeEntryGate({ entry, onConfirm }: { entry: ZipEntry; onConfirm: () => void }) {
  return (
    <div className="space-y-2 rounded-md border border-border-subtle bg-surface-sunken p-3">
      <Badge tone="caution" glyph="!">
        Large entry
      </Badge>
      <p className="text-xs leading-relaxed text-muted">
        This entry inflates to {formatBytes(entry.uncompressedSize)}. It is not read on
        click — opening it decompresses the whole thing and renders it as one block of
        text.
      </p>
      <Button onClick={onConfirm} variant="solid" title={entry.name}>
        Load anyway ({formatBytes(entry.uncompressedSize)})
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tree
// ---------------------------------------------------------------------------

/**
 * Synthesize a folder hierarchy from flat, '/'-separated entry names. The archives
 * carry no directory records at all, so a browser that only listed real entries would
 * show one flat wall of 337 paths.
 */
function buildTree(entries: readonly ZipEntry[]): DirNode {
  const root: DirNode = { name: '', path: '', dirs: new Map(), files: [] };

  for (const entry of entries) {
    const segments = entry.name.split('/').filter((segment) => segment.length > 0);
    if (segments.length === 0) continue;

    let node = root;
    for (let i = 0; i < segments.length - 1; i++) {
      const segment = segments[i];
      let child = node.dirs.get(segment);
      if (child === undefined) {
        child = {
          name: segment,
          path: node.path === '' ? segment : `${node.path}/${segment}`,
          dirs: new Map(),
          files: [],
        };
        node.dirs.set(segment, child);
      }
      node = child;
    }
    node.files.push(entry);
  }

  return root;
}

function countDescendants(node: DirNode): { files: number; bytes: number } {
  let files = node.files.length;
  let bytes = node.files.reduce((sum, entry) => sum + entry.uncompressedSize, 0);
  for (const child of node.dirs.values()) {
    const sub = countDescendants(child);
    files += sub.files;
    bytes += sub.bytes;
  }
  return { files, bytes };
}

function TreeLevel({
  node,
  depth,
  forceOpen,
  selectedPath,
  onSelect,
}: {
  node: DirNode;
  depth: number;
  forceOpen: boolean;
  selectedPath: string | null;
  onSelect: (entry: ZipEntry) => void;
}) {
  const dirs = useMemo(
    () => [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name)),
    [node],
  );
  const files = useMemo(
    () => [...node.files].sort((a, b) => a.name.localeCompare(b.name)),
    [node],
  );

  return (
    <ul className="min-w-0">
      {dirs.map((dir) => {
        const stats = countDescendants(dir);
        return (
          <li key={dir.path} className="min-w-0">
            <details open={forceOpen || depth === 0}>
              <summary
                className="flex cursor-pointer items-baseline gap-2 rounded px-1.5 py-1 hover:bg-surface-sunken"
                style={{ paddingLeft: `${depth * 12 + 6}px` }}
              >
                <span className="break-path font-mono text-xs font-medium text-foreground">
                  {dir.name}/
                </span>
                <span className="tnum shrink-0 text-xs text-faint">
                  {stats.files} · {formatBytes(stats.bytes)}
                </span>
              </summary>
              <TreeLevel
                node={dir}
                depth={depth + 1}
                forceOpen={forceOpen}
                selectedPath={selectedPath}
                onSelect={onSelect}
              />
            </details>
          </li>
        );
      })}

      {files.length > 0 && dirs.length > 0 && depth === 0 ? (
        <li className="px-1.5 pt-2">
          <SectionLabel>Root files</SectionLabel>
        </li>
      ) : null}

      {files.map((entry) => {
        const isSelected = entry.name === selectedPath;
        const leaf = entry.name.slice(entry.name.lastIndexOf('/') + 1);
        return (
          <li key={entry.name} className="min-w-0">
            <button
              type="button"
              onClick={() => onSelect(entry)}
              aria-current={isSelected ? 'true' : undefined}
              title={entry.name}
              style={{ paddingLeft: `${depth * 12 + 6}px` }}
              className={`flex w-full min-w-0 items-baseline gap-2 rounded px-1.5 py-1 text-left transition-colors ${
                isSelected
                  ? 'bg-accent/10 text-accent'
                  : 'text-muted hover:bg-surface-sunken hover:text-foreground'
              }`}
            >
              <span className="break-path min-w-0 flex-1 font-mono text-xs">{leaf}</span>
              <span className="tnum shrink-0 text-xs text-faint">
                {formatBytes(entry.uncompressedSize)}
              </span>
              {entry.uncompressedSize > LARGE_ENTRY_BYTES ? (
                <span
                  aria-hidden="true"
                  title="Large — needs confirmation before loading"
                  className={`shrink-0 text-xs ${toneText('caution')}`}
                >
                  !
                </span>
              ) : null}
            </button>
            {isSelected ? (
              <p
                className="pb-1 text-xs text-faint"
                style={{ paddingLeft: `${depth * 12 + 6}px` }}
              >
                {formatTimestamp(new Date(entry.lastModified))}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
