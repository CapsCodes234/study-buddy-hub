import { useLayoutEffect, useState } from 'react';
import { useOffline } from '@/lib/useOffline';

// Several of these screens follow one another while the app opens. They share one count, so the message doesn't start over.
let began = 0;
let ended = 0;

/**
 * Fills the screen while the app opens. It says why when that takes longer, and leaves a way out.
 * It is part of the first file the app loads, so it uses no shared components.
 */
export function AuthLoadingScreen({ retrying = false }: { retrying?: boolean }) {
  const offline = useOffline();
  const [waited, setWaited] = useState(0);
  useLayoutEffect(() => {
    if (performance.now() - ended > 1_000) began = performance.now();
    const update = () => setWaited(performance.now() - began);
    update();
    const timer = setInterval(update, 500);
    return () => { clearInterval(timer); ended = performance.now(); };
  }, []);
  const long = waited >= 10_000;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-6">
      <div
        className="flex items-center gap-3 text-sm text-muted-foreground"
        role="status"
        aria-live="polite"
      >
        <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent" />
        {offline && waited >= 2_000 ? 'You’re offline. Study Buddy Hub opens when you’re connected again.'
          : long ? 'This is taking longer than usual. Check your connection.'
          : retrying ? 'Something didn’t load. Trying again…'
          : 'Opening Study Buddy Hub…'}
      </div>
      {long && <button
        type="button"
        className="min-h-11 rounded-md border border-input px-4 text-sm font-medium hover:bg-accent hover:text-accent-foreground"
        onClick={() => window.location.reload()}
      >Try again</button>}
    </main>
  );
}
