import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { AuthLoadingScreen } from '@/components/auth/AuthLoadingScreen';
import { useAuth } from '@/features/auth/useAuth';
import { authFailure } from '@/features/auth/authNavigation';

export default function PasswordReset() {
  const { user, loading, recovering, requestReset, updatePassword, signOut } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  if (loading) return <AuthLoadingScreen />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      if (user) {
        await updatePassword(password);
        setPassword('');
      } else {
        await requestReset(email);
      }
      setDone(true);
    } catch (reason) {
      setError(authFailure(reason, user
        ? 'Password update failed. Sign in again or request a new recovery link.'
        : 'Unable to request a reset. Check the email address and try again.'));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-10">
      <section className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-6 sm:p-8">
        <span className="font-semibold text-primary">Study Buddy Hub</span>
        <h1 className="text-2xl font-semibold tracking-tight">{user ? 'Choose a new password' : 'Reset your password'}</h1>
        {done ? <div className="space-y-5">
          <p role="status">{user ? 'Your password has been updated.' : 'If an account exists for that address, check your inbox for a reset link.'}</p>
          <Button onClick={() => navigate(user ? '/' : '/login', { replace: true })}>{user ? 'Continue to dashboard' : 'Back to sign in'}</Button>
        </div> : <form onSubmit={submit} className="space-y-5">
          <p className="break-words text-sm text-muted-foreground">{user
            ? 'This changes the password for ' + user.email + '.'
            : 'Enter the email you use to sign in. If a link has expired, request a new one here.'}</p>
          {user ? <div className="space-y-2">
            <Label htmlFor="new-password">New password</Label>
            {/* Lets password managers save the new password against the right account. */}
            <input type="email" name="email" autoComplete="username" value={user.email ?? ''} readOnly hidden />
            <PasswordInput id="new-password" autoComplete="new-password" required minLength={8} maxLength={128}
              value={password} onChange={e => setPassword(e.target.value)} aria-describedby="new-password-hint" />
            <p id="new-password-hint" className="text-xs text-muted-foreground">Use at least 8 characters.</p>
          </div> : <div className="space-y-2">
            <Label htmlFor="reset-email">Email</Label>
            <Input id="reset-email" className="h-11" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />
          </div>}
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <Button className="h-11 w-full" disabled={pending}>{pending ? 'Please wait…' : user ? 'Update password' : 'Send reset link'}</Button>
          {recovering
            ? <Button type="button" variant="ghost" className="w-full" onClick={() => {
                void signOut().then(() => navigate('/login', { replace: true }))
                  .catch(() => setError('Couldn’t sign out. Check your connection and retry.'));
              }}>Cancel and sign out</Button>
            : <Link className="block text-center text-sm font-medium text-primary" to={user ? '/settings' : '/login'}>{user ? 'Back to settings' : 'Back to sign in'}</Link>}
        </form>}
      </section>
    </main>
  );
}
