'use client';

import { Suspense, type ReactNode } from 'react';

import { ArchiveProvider } from '../hooks/useArchive';

/**
 * Client-side composition root.
 *
 * `useSearchParams` suspends, so the whole tree that reads view state sits behind one
 * Suspense boundary here rather than scattering them through the views.
 */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ArchiveProvider>
      <Suspense fallback={<BootFallback />}>{children}</Suspense>
    </ArchiveProvider>
  );
}

function BootFallback() {
  return (
    <div className="flex flex-1 items-center justify-center">
      <p className="text-sm text-faint">Loading…</p>
    </div>
  );
}
