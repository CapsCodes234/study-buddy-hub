import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { AuthLoadingScreen } from './components/auth/AuthLoadingScreen';
import { registerUpdates } from './appUpdates';
import './lib/install';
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
root.render(<AuthLoadingScreen />);
void import('./App').then(({default:App}) => {
  root.render(<AppBoundary><App /></AppBoundary>);
}).catch(() => root.render(<Unavailable />));

if (import.meta.env.PROD) {
  void registerUpdates().catch(() => { /* Online use remains available even if registration fails. */ });
}
