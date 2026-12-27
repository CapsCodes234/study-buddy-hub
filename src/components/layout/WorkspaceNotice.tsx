import { CircleAlert, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Failure } from '@/lib/recovery';

type Reason = Failure | 'offline';
const headings: Record<Reason, string> = {
  offline: 'You’re offline',
  connection: 'We couldn’t open your workspace',
  'sign-in': 'Sign in again',
  access: 'This account can’t open these records',
  profile: 'This account has no profile',
};
const texts: Record<Reason, string> = {
  offline: 'Your workspace opens when you’re connected again.',
  connection: 'Check your connection and try again. Your saved work isn’t affected.',
  'sign-in': 'Study Buddy Hub no longer accepts this sign-in. Your saved work isn’t affected.',
  access: 'Sign in again. If this keeps happening, ask the site administrator.',
  profile: 'You’re signed in, but your workspace can’t open without a profile. Ask the site administrator to check your account.',
};

/** Says why records are missing or out of date, and what the student can do about it. */
export function WorkspaceNotice({ failure, open, refreshing, onRetry, onSignIn }: {
  failure: Reason;
  /** Records loaded earlier are still on screen. */
  open: boolean;
  refreshing: boolean;
  onRetry: () => void;
  onSignIn: () => void;
}) {
  const passing = failure === 'offline' || failure === 'connection';
  const Icon = passing ? WifiOff : CircleAlert;
  return <section role="alert" className="panel flex flex-wrap items-center justify-between gap-3">
    <div className="flex min-w-0 max-w-2xl items-start gap-3">
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div><h2 className="font-semibold">{open && failure === 'connection' ? 'We couldn’t refresh your workspace' : headings[failure]}</h2>
      <p className="text-sm text-muted-foreground">{open && passing
        ? 'These records may be out of date. Check your connection and retry before making changes.' : texts[failure]}</p></div>
    </div>
    <div className="flex flex-wrap gap-2">
      {(failure === 'sign-in' || failure === 'access') && <Button onClick={onSignIn}>Sign in again</Button>}
      <Button onClick={onRetry} disabled={refreshing} variant="outline">
        <RefreshCw className={refreshing ? 'motion-safe:animate-spin' : undefined} />{refreshing ? 'Retrying…' : 'Retry'}
      </Button>
    </div>
  </section>;
}
