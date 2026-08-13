'use client';

/**
 * Session-scoped archive state.
 *
 * Archives live only in memory. A hard refresh loses them, which is why navigation is
 * search-param state rather than real routes — see `useViewState`. Archives opened this
 * session are kept in a list so switching between them costs nothing: the parsed
 * `Artifact` is immutable and already built, and the `File` handle stays disk-backed.
 */

import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { ArtifactArchive } from '../lib/zip/archive';
import {
  ArchiveUnavailableError,
  CorruptZipError,
  MissingEntryError,
  UnsupportedZipError,
} from '../lib/zip/errors';
import { buildArtifact } from '../lib/domain/build-index';
import type { Artifact } from '../lib/domain/types';

export interface LoadedArchive {
  /** Stable within a session; the file name may repeat across different drops. */
  key: string;
  archive: ArtifactArchive;
  artifact: Artifact;
}

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

interface ArchiveState {
  archives: readonly LoadedArchive[];
  activeKey: string | null;
  status: LoadStatus;
  error: string | null;
  /** File name being read, for the progress message. */
  loadingName: string | null;
}

export interface ArchiveContextValue extends ArchiveState {
  active: LoadedArchive | null;
  load: (file: File) => Promise<void>;
  select: (key: string) => void;
  close: (key: string) => void;
  clearError: () => void;
}

const ArchiveContext = createContext<ArchiveContextValue | null>(null);

let keyCounter = 0;

export function ArchiveProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ArchiveState>({
    archives: [],
    activeKey: null,
    status: 'idle',
    error: null,
    loadingName: null,
  });

  const load = useCallback(async (file: File) => {
    setState((prev) => ({
      ...prev,
      status: 'loading',
      error: null,
      loadingName: file.name,
    }));

    try {
      const archive = await ArtifactArchive.open(file);
      const artifact = await buildArtifact(archive);
      const key = `a${++keyCounter}:${file.name}`;

      // Indexing is fast (~3.2 MB worst case) but the commit re-renders every view, so
      // it goes through a transition to keep the drop zone responsive.
      startTransition(() => {
        setState((prev) => ({
          archives: [...prev.archives, { key, archive, artifact }],
          activeKey: key,
          status: 'ready',
          error: null,
          loadingName: null,
        }));
      });
    } catch (error: unknown) {
      setState((prev) => ({
        ...prev,
        status: 'error',
        error: describeLoadError(error, file.name),
        loadingName: null,
      }));
    }
  }, []);

  const select = useCallback((key: string) => {
    setState((prev) =>
      prev.archives.some((a) => a.key === key)
        ? { ...prev, activeKey: key, status: 'ready', error: null }
        : prev,
    );
  }, []);

  const close = useCallback((key: string) => {
    setState((prev) => {
      const archives = prev.archives.filter((a) => a.key !== key);
      const activeKey =
        prev.activeKey === key ? (archives.at(-1)?.key ?? null) : prev.activeKey;
      return {
        ...prev,
        archives,
        activeKey,
        status: archives.length > 0 ? 'ready' : 'idle',
      };
    });
  }, []);

  const clearError = useCallback(() => {
    setState((prev) => ({
      ...prev,
      error: null,
      status: prev.archives.length > 0 ? 'ready' : 'idle',
    }));
  }, []);

  const value = useMemo<ArchiveContextValue>(() => {
    const active = state.archives.find((a) => a.key === state.activeKey) ?? null;
    return { ...state, active, load, select, close, clearError };
  }, [state, load, select, close, clearError]);

  return <ArchiveContext.Provider value={value}>{children}</ArchiveContext.Provider>;
}

export function useArchive(): ArchiveContextValue {
  const value = useContext(ArchiveContext);
  if (!value) {
    throw new Error('useArchive must be used inside <ArchiveProvider>');
  }
  return value;
}

/**
 * Turn a thrown error into something a reader can act on.
 *
 * The zip layer throws typed errors precisely so this can distinguish "you dropped a
 * PDF" from "this archive uses ZIP64" from "the file moved while you were reading it" —
 * three very different next steps for the user.
 */
function describeLoadError(error: unknown, fileName: string): string {
  if (error instanceof ArchiveUnavailableError) {
    return `${fileName} is no longer readable — it may have been moved or deleted. Drop it again.`;
  }
  if (error instanceof UnsupportedZipError) {
    switch (error.kind) {
      case 'zip64':
        return `${fileName} is a ZIP64 archive, which this reader does not support.`;
      case 'encrypted':
        return `${fileName} is encrypted and cannot be read.`;
      case 'multidisk':
        return `${fileName} is a multi-disk archive, which this reader does not support.`;
      default:
        return `${fileName} uses an unsupported compression method.`;
    }
  }
  if (error instanceof CorruptZipError) {
    return `${fileName} does not look like a readable zip archive. ${error.message}`;
  }
  if (error instanceof MissingEntryError) {
    return `${fileName} is missing an expected entry: ${error.path}`;
  }
  return `Could not read ${fileName}: ${
    error instanceof Error ? error.message : String(error)
  }`;
}
