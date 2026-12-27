import { useEffect, useState } from 'react';
import { useOffline } from '@/lib/useOffline';

/**
 * Fills the screen while the app opens. It says why when that takes longer, and leaves a way out.
 * It is part of the first file the app loads, so it uses no shared components.
 */
export function AuthLoadingScreen({ retrying = false }: { retrying?: boolean }) {
  const offline = useOffline();
  const [waited, setWaited] = useState<'' | 'some' | 'long'>('');
  useEffect(() => {
    const timers = [setTimeout(() => setWaited('some'), 2_000), setTimeout(() => setWaited('long'), 10_000)];
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-6">
      <div
        className="flex items-center gap-3 text-sm text-muted-foreground"
        role="status"
        aria-live="polite"
      >
        <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent" />
        {offline && waited ? 'You’re offline. Study Buddy Hub opens when you’re connected again.'
          : waited === 'long' ? 'This is taking longer than usual. Check your connection.'
          : retrying ? 'Something didn’t load. Trying again…'
          : 'Opening Study Buddy Hub…'}
      </div>
      {waited === 'long' && <button
        type="button"
        className="min-h-11 rounded-md border border-input px-4 text-sm font-medium hover:bg-accent hover:text-accent-foreground"
        onClick={() => window.location.reload()}
      >Try again</button>}
    </main>
  );
}
