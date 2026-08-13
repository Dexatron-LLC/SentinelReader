import { Providers } from './providers';
import { AppShell } from '../components/artifact/AppShell';

/**
 * Server-component shell. All the work happens in the browser — the archive never
 * leaves the machine — so this only sets up the client boundary.
 */
export default function Home() {
  return (
    <Providers>
      <AppShell />
    </Providers>
  );
}
