import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Download, UserRound } from 'lucide-react';
import { useAuth } from '@/features/auth/useAuth';
import { dateKey, type Workspace } from '@/features/study/model';
import { reveal } from '@/lib/reveal';
import { useTheme } from '@/components/ui/ThemeProvider';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { SubjectManageSection } from '@/components/subjects/SubjectManageSection';
import { LegacyImport } from './LegacyImport';

import { ReminderSettings } from './ReminderSettings';

function Profile() {
  const {user, profile, updateName} = useAuth();
  const [name,setName] = useState(profile?.display_name ?? '');
  const [busy,setBusy] = useState(false);
  const [result,setResult] = useState('');
  return <section className="panel space-y-4">
    <h2 className="section-title flex items-center gap-2"><UserRound aria-hidden className="size-5" />Your account</h2>
    <p className="text-sm text-muted-foreground">{user?.email}</p>
    <form className="flex flex-wrap items-end gap-3" onSubmit={async e => {
      e.preventDefault();
      if (busy) return;
      setBusy(true);
      setResult('');
      try {
        const saved = await updateName(name);
        setName(saved.display_name || '');
        setResult('Profile saved.');
      } catch { setResult('Unable to save. Check your connection and try again.'); }
      finally { setBusy(false); }
    }}>
      <label className="field flex-1 basis-44">Display name<Input autoComplete="nickname" maxLength={80} value={name} disabled={busy}
        onChange={e => {setName(e.target.value); setResult('');}} /></label>
      <Button disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</Button>
    </form>
    {result && <p role="status" className="text-sm">{result}</p>}
    <Link to="/reset-password" className="inline-flex min-h-8 items-center text-sm font-medium underline">Change password</Link>
  </section>;
}

function Appearance() {
  const {theme, setTheme, reducedMotion, setReducedMotion, highContrast, setHighContrast} = useTheme();
  return <section className="panel space-y-4">
    <h2 className="section-title">Appearance</h2>
    <p className="text-sm text-muted-foreground">These preferences apply to everyone using this browser.</p>
    <label className="field">Theme<select className="control" value={theme} onChange={e => setTheme(e.target.value as typeof theme)}>
      <option value="system">Use device setting</option><option value="light">Light</option><option value="dark">Dark</option>
    </select></label>
    <label className="flex min-h-9 items-center gap-3 text-sm"><input className="size-5" type="checkbox" checked={reducedMotion} onChange={e => setReducedMotion(e.target.checked)} />Reduce motion</label>
    <label className="flex min-h-9 items-center gap-3 text-sm"><input className="size-5" type="checkbox" checked={highContrast} onChange={e => setHighContrast(e.target.checked)} />High contrast</label>
  </section>;
}

function exportRecords({subjects,data}: Workspace) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), subjects, data },null,2)],{type:'application/json'}));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'study-buddy-' + dateKey() + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export default function Settings(props: Workspace) {
  const {hash, key} = useLocation();
  const {user} = useAuth();
  useEffect(() => {if (hash === '#subjects' || hash === '#reminders') reveal(document.getElementById(hash.slice(1)));}, [hash, key]);
  return <>
    <h1 className="page-title">Settings</h1>
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <div className="min-w-0 space-y-6">
        <Profile />
        <section id="subjects" tabIndex={-1}><SubjectManageSection /></section>
        <section className="panel space-y-4 text-sm leading-relaxed">
          <h2 className="section-title">Your study data</h2>
          <p>Changes are saved to your account when you’re online. Sign out before sharing this device. Appearance preferences remain on this browser.</p>
          <p>Download a private JSON copy of active subjects and study records. Restore archived subjects first to include them. Keep the file safe.</p>
          <Button variant="outline" onClick={() => exportRecords(props)}><Download />Export study data</Button>
          <LegacyImport {...props} />
          <details>
            <summary className="cursor-pointer font-medium">Request account deletion</summary>
            <p className="mt-3">Export anything you want to keep. Request a private deletion channel from the <a className="underline" href="https://github.com/CapsCodes234/study-buddy-hub/issues/new" rel="noreferrer" target="_blank">project maintainer</a>. The issue is public. Only write “Please provide a private account deletion channel”.</p>
            <p className="mt-2">Share your account email only through the verified private channel. The maintainer will verify ownership and ask for final confirmation before removing the account and its study records. Never share passwords, sign-in links or study data.</p>
          </details>
        </section>
      </div>
      <div className="min-w-0 space-y-6">
        {user && <ReminderSettings key={user.id} owner={user.id} />}
        <Appearance />
        <section className="panel space-y-3 text-sm"><h2 className="section-title">Course materials</h2>
          <p>Choose a subject to review a syllabus or assessment file. Each subject has a stable accent. Your app theme stays the same.</p>
          <Button variant="outline" asChild><Link to="/subjects?open=import">Import CSV or PDF</Link></Button>
        </section></div>
    </div>
  </>;
}
