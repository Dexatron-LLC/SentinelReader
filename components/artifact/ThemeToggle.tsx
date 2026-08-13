'use client';

import { useSyncExternalStore } from 'react';

type Theme = 'light' | 'dark';

const STORAGE_KEY = 'sentinel-theme';

/**
 * Light/dark toggle.
 *
 * The initial class is applied by an inline script in the root layout, before first
 * paint, so there is no flash. This component reflects that state.
 *
 * The theme lives on `document.documentElement`, which makes it external state — so it
 * is read through `useSyncExternalStore` rather than mirrored into React state by an
 * effect. That gives a distinct server snapshot (`null`) for the prerender, so the
 * markup React generates on the server and the markup it hydrates against agree, and
 * there is no cascading render on mount.
 */
export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const toggle = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Private browsing or a full quota — losing the preference is not worth failing
      // the toggle over.
    }
    emit();
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={
        theme ? `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme` : 'Toggle colour theme'
      }
      className="rounded-md border border-border-subtle px-2 py-1.5 text-xs text-muted transition-colors hover:bg-surface-sunken hover:text-foreground"
    >
      {/* A neutral glyph on the server snapshot keeps the hydrated markup identical. */}
      <span aria-hidden="true">
        {theme === 'dark' ? '☾' : theme === 'light' ? '☀' : '◐'}
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// The external store: the class on <html>, plus the OS preference behind it.
// ---------------------------------------------------------------------------

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);

  // The OS preference matters only while no explicit choice is stored.
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', onChange);

  return () => {
    listeners.delete(onChange);
    media.removeEventListener('change', onChange);
  };
}

function getSnapshot(): Theme {
  const root = document.documentElement;
  if (root.classList.contains('dark')) return 'dark';
  if (root.classList.contains('light')) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** No DOM during prerender, so the button renders its neutral state. */
function getServerSnapshot(): null {
  return null;
}
