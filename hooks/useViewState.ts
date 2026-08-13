'use client';

/**
 * Navigation as search-param state.
 *
 * There are no file-system routes here on purpose: the archive lives only in memory, so
 * a URL like `/trial/claude-opus-4-8_7` would render into an empty provider after any
 * refresh — a deep link that structurally cannot work. Search params give the same
 * back/forward behaviour without making a promise the app cannot keep.
 *
 * `history.pushState` is integrated with the Next router in v16, so `useSearchParams`
 * stays in sync without a navigation.
 */

import { useSearchParams } from 'next/navigation';
import { useCallback, useMemo } from 'react';

export const VIEWS = [
  'triage',
  'judge',
  'agents',
  'tests',
  'trials',
  'trial',
  'files',
  'diagnostics',
] as const;

export type ViewName = (typeof VIEWS)[number];

export const TRIAL_TABS = [
  'overview',
  'verifier',
  'exception',
  'transcript',
  'raw',
] as const;

export type TrialTab = (typeof TRIAL_TABS)[number];

export interface ViewState {
  view: ViewName;
  /** Trial directory id, when `view === 'trial'`. */
  trial: string | null;
  tab: TrialTab;
  /** Free-text filter, shared by the tables that support one. */
  q: string | null;
}

/** Remembered across a refresh so we can offer to restore the view after a re-drop. */
const SESSION_KEY = 'sentinel-view';

export function useViewState() {
  const params = useSearchParams();

  const state = useMemo<ViewState>(
    () => ({
      view: parseEnum(params.get('view'), VIEWS, 'triage'),
      trial: params.get('trial'),
      tab: parseEnum(params.get('tab'), TRIAL_TABS, 'overview'),
      q: params.get('q'),
    }),
    [params],
  );

  const navigate = useCallback(
    (patch: Partial<ViewState>, options?: { replace?: boolean }) => {
      const next = new URLSearchParams(window.location.search);

      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === undefined || value === '') next.delete(key);
        else next.set(key, String(value));
      }

      // Leaving a trial should not strand its tab in the URL.
      if (patch.view !== undefined && patch.view !== 'trial' && patch.trial === undefined) {
        next.delete('trial');
        next.delete('tab');
      }

      const query = next.toString();
      const url = query ? `?${query}` : window.location.pathname;

      if (options?.replace) window.history.replaceState(null, '', url);
      else window.history.pushState(null, '', url);

      rememberView(query);
    },
    [],
  );

  const openTrial = useCallback(
    (dirId: string, tab: TrialTab = 'overview') => {
      navigate({ view: 'trial', trial: dirId, tab });
    },
    [navigate],
  );

  return { ...state, navigate, openTrial };
}

function parseEnum<T extends string>(
  value: string | null,
  allowed: readonly T[],
  fallback: T,
): T {
  return value && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function rememberView(query: string): void {
  try {
    sessionStorage.setItem(SESSION_KEY, query);
  } catch {
    // Private browsing or a full quota — losing the restore hint is not worth failing a
    // navigation over.
  }
}

/** The file name and query from the last session, for the post-refresh restore prompt. */
export function readRememberedView(): string | null {
  try {
    return sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function rememberArchiveName(fileName: string): void {
  try {
    sessionStorage.setItem('sentinel-archive', fileName);
  } catch {
    // Non-fatal; see above.
  }
}

export function readRememberedArchiveName(): string | null {
  try {
    return sessionStorage.getItem('sentinel-archive');
  } catch {
    return null;
  }
}
