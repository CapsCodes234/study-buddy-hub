import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { toast } from 'sonner';
import './index.css';

function Unavailable() {
  return <main className="mx-auto max-w-md space-y-4 px-5 py-20">
    <p className="font-semibold">Study Buddy Hub</p>
    <h1 className="page-title">The app couldn’t start</h1>
    <p>Check your connection and reload. If this keeps happening, ask the site administrator to check the deployment configuration.</p>
    <button className="rounded-md bg-primary px-4 py-2 text-primary-foreground" onClick={() => location.reload()}>Reload</button>
  </main>;
}

class AppBoundary extends Component<{children: ReactNode}> {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  render() { return this.state.failed ? <Unavailable /> : this.props.children; }
}

const root = createRoot(document.getElementById('root')!);
root.render(<div role="status" className="grid min-h-screen place-items-center font-semibold">Opening Study Buddy Hub…</div>);
void import('./App').then(({default:App}) => {
  root.render(<AppBoundary><App /></AppBoundary>);
}).catch(() => root.render(<Unavailable />));

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void import('virtual:pwa-register').then(({ registerSW }) => {
    const update = registerSW({
      immediate: true,
      onNeedRefresh() {
        toast('Update available', {
          description: 'Save any open work, then reload to use the new version.',
          duration: Infinity,
          action: { label: 'Reload', onClick: () => void update(true) },
          cancel: { label: 'Later', onClick: () => undefined },
        });
      },
      onRegisteredSW(_url, registration) {
        if (!registration) return;
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible' && navigator.onLine) void registration.update().catch(() => undefined);
        });
      },
    });
  }).catch(() => { /* Registration is optional. The online app remains usable. */ });
}
