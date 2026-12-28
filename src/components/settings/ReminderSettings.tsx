import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Download, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { install, runsInstalled, useInstall } from '@/lib/install';
import {
  connectDevice, getDevices, getPreferences, permission, removeDevice, ReminderError, savePreferences,
  testDevice, type Preferences,
} from '@/features/notifications/push';

const states = {
  default: 'Permission hasn’t been requested. Allow notifications when you connect this device.',
  granted: 'This browser allows notifications.',
  denied: 'Notifications are blocked. To reconnect, allow notifications for this site in your browser and device settings.',
  install: 'Add Study Buddy Hub to your Home Screen, then open it from there to enable notifications.',
  unsupported: 'This browser cannot receive background reminders. Try an updated browser outside private mode.',
};
const categories = [
  ['study_reminders', 'Study sessions'], ['task_reminders', 'Planner tasks'],
  ['deadline_reminders', 'Deadlines'], ['exam_reminders', 'Exams'],
  ['daily_summary', 'Today’s plan at 8 am'], ['overdue_digest', 'Overdue work at 5 pm'],
] as const;
const tests = {
  accepted: 'The push service accepted your test. Check your device to confirm it appeared.',
  expired: 'The subscription expired. Connect again to receive reminders.',
  rejected: 'The push service declined the test. Check device settings and reconnect.',
  retry: 'The push service did not confirm this test. Wait a minute and try again.',
};
const detected = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const zones = (Intl as typeof Intl & {supportedValuesOf?: (type: 'timeZone') => string[]})
  .supportedValuesOf?.('timeZone') ?? [];
const check = 'flex min-h-11 items-center gap-3 text-sm cursor-pointer';
const hint = 'text-sm leading-relaxed text-muted-foreground';

function ConnectButton({disabled, onConnect}: {disabled: boolean; onConnect: () => void}) {
  const [worker, setWorker] = useState<'starting' | 'slow' | 'ready'>('starting');
  useEffect(() => {
    let mounted = true;
    const timer = window.setTimeout(() => setWorker('slow'), 15000);
    // Wait before enabling the button so the click itself can request permission.
    void navigator.serviceWorker.ready.then(() => {
      window.clearTimeout(timer);
      if (mounted) setWorker('ready');
    });
    return () => {
      mounted = false;
      window.clearTimeout(timer);
    };
  }, []);

  return <>
    <Button disabled={disabled || worker !== 'ready'} onClick={onConnect}>Connect this device</Button>
    {worker !== 'ready' && <p role="status" className={hint}>{worker === 'slow'
      ? 'Still preparing notifications. Check your connection. If this continues, save your work and reload.'
      : 'Preparing notifications on this device…'}</p>}
  </>;
}

function Installation() {
  const {offer, installed} = useInstall();
  const [result, setResult] = useState('');
  const summary = useRef<HTMLElement>(null);
  async function start() {
    const outcome = await install();
    setResult(outcome === 'accepted' ? '' : outcome === 'dismissed'
      ? 'Not installed. You can still install it from the browser’s menu.'
      : 'The browser couldn’t open its installation window. Use the steps below.');
    // The button is gone now, because each offer from the browser works once.
    summary.current?.focus();
  }
  const status = runsInstalled() ? 'You’re using the installed app.' : installed ? 'The app is installed on this device.' : result;
  return <details className="text-sm">
    <summary ref={summary} className="cursor-pointer py-3 font-medium text-primary">Install on a phone, tablet or computer</summary>
    {offer && !runsInstalled() && <Button type="button" className="mb-3 h-11" onClick={() => void start()}><Download aria-hidden />Install app</Button>}
    <p role="status" className={status && 'mb-3'}>{status}</p>
    <ul className="list-disc space-y-2 pl-5 leading-relaxed">
      <li><strong>Android</strong> · Open the browser menu and choose Install app or Add to Home screen.</li>
      <li><strong>iPhone or iPad</strong> · Use Share, then Add to Home Screen. If it’s missing, open this site in Safari. Open the app from its new icon. Reminders need iOS or iPadOS 16.4 or later.</li>
      <li><strong>Desktop</strong> · In Chrome or Edge, choose the install icon in the address bar or Install in the browser’s menu. In Safari on a Mac, choose File, then Add to Dock.</li>
    </ul>
    <p className="mt-3">Sign in and return to Settings to connect. You need internet to load and save study records. Save your work before choosing Update now.</p>
  </details>;
}

type Save = (changes: Partial<Preferences>) => void;

function Timing({prefs, save}: {prefs: Preferences; save: Save}) {
  const [quiet, setQuiet] = useState(!!prefs.quiet_hours_start);
  const [start, setStart] = useState(prefs.quiet_hours_start?.slice(0,5) ?? '22:00');
  const [end, setEnd] = useState(prefs.quiet_hours_end?.slice(0,5) ?? '07:00');
  const [tz, setTz] = useState(prefs.reminder_timezone);
  const invalid = quiet && (!start || !end || start === end);
  return <div className="space-y-3">
    <label className="field">Default reminder time
      <select className="control" value={prefs.lead_minutes} onChange={e => save({lead_minutes: Number(e.target.value)})}>
        {Array.from(new Set([0,5,10,15,30,60,120,1440,10080,prefs.lead_minutes])).sort((a,b)=>a-b).map(m =>
          <option value={m} key={m}>{m === 0 ? 'At the start' : m === 1440 ? '1 day before' : m === 10080 ? '1 week before' : m + ' minutes before'}</option>)}
      </select>
    </label>
    <p className={hint}>All-day items use 9 am. You can change the lead time for individual planner items.</p>
    <label className="field">Reminder time zone
      {zones.length > 0 ? <select className="control" value={tz} onChange={e => setTz(e.target.value)}>
        {[...new Set([detected, 'UTC', prefs.reminder_timezone, ...zones])].map(z =>
          <option value={z} key={z}>{z.replace(/_/g,' ')}{z === detected ? ' (this device)' : ''}</option>)}
      </select> : <Input value={tz} onChange={e => setTz(e.target.value)} maxLength={64} />}
    </label>
    {tz !== detected && <Button type="button" size="sm" variant="outline" onClick={()=>setTz(detected)}>Use {detected.replace(/_/g,' ')}</Button>}
    <label className={check}><input type="checkbox" className="size-5" checked={quiet}
      onChange={e => setQuiet(e.target.checked)} />Quiet hours</label>
    {quiet && <div className="grid grid-cols-2 gap-3">
      <label className="field min-w-0">From<Input type="time" value={start} onChange={e=>setStart(e.target.value)} /></label>
      <label className="field min-w-0">Until<Input type="time" value={end} onChange={e=>setEnd(e.target.value)} /></label>
    </div>}
    {invalid && <p role="alert" className="text-sm text-destructive">Choose different start and end times.</p>}
    <p className={hint}>Reminders during quiet hours are skipped. Missed reminders expire after 10 minutes. A manual test can arrive during quiet hours.</p>
    <Button type="button" variant="outline" disabled={invalid || !tz.trim()} onClick={()=>save({
      reminder_timezone: tz.trim(), quiet_hours_start: quiet ? start : null, quiet_hours_end: quiet ? end : null,
    })}>Save zone and quiet hours</Button>
  </div>;
}

export function ReminderSettings({owner}: {owner: string}) {
  const client = useQueryClient();
  const key = ['reminders', owner, 'settings'];
  const prefsQuery = useQuery({queryKey: key, queryFn: () => getPreferences(owner), retry: false});
  const deviceQuery = useQuery({queryKey: ['reminders',owner,'devices'], queryFn: () => getDevices(owner),
    retry: false, enabled: !!prefsQuery.data});
  const [state, setState] = useState(permission);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [label, setLabel] = useState('My browser');
  const [pending, setPending] = useState<Partial<Preferences>>({});
  const prefs = prefsQuery.data ? {...prefsQuery.data, ...pending} : null;
  const devices = deviceQuery.data;
  useEffect(() => {
    const checkState = () => setState(permission());
    document.addEventListener('visibilitychange', checkState);
    window.addEventListener('focus', checkState);
    return () => {
      document.removeEventListener('visibilitychange', checkState);
      window.removeEventListener('focus', checkState);
    };
  }, []);

  async function action(run: () => Promise<string>, refresh = false) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    setMessage('Working…');
    try { setMessage(await run()); }
    catch (error) {
      setFailed(true);
      setMessage(error instanceof ReminderError ? error.message : 'Couldn’t finish. Check your connection and try again.');
    } finally {
      setState(permission());
      if (refresh) await deviceQuery.refetch();
      setBusy(false);
    }
  }
  const save: Save = changes => void action(async () => {
    // Switches reflect the click immediately. Keep edits local until the server confirms.
    if (!('reminder_timezone' in changes)) setPending(changes);
    try {
      const result = await savePreferences(owner, changes);
      client.setQueryData(key, result);
      return 'Reminder preferences saved.';
    } finally { setPending({}); }
  });

  return <section id="reminders" tabIndex={-1} className="panel min-w-0 space-y-3">
    <h2 className="section-title flex items-center gap-2"><Bell className="size-5" aria-hidden />Study reminders</h2>
    <p className={hint}>Get a private reminder to open your planner, even when the app is closed. The notification hides your subjects, titles and notes. Reminders due together arrive as one notification, and your planner lists them all. Delivery depends on your browser, connection and device settings.</p>
    <Installation />
    {prefsQuery.isPending && <p role="status">Loading reminders…</p>}
    {prefsQuery.isError && <Button variant="outline" onClick={()=>void prefsQuery.refetch()}>Retry reminder settings</Button>}
    {prefs && <fieldset disabled={busy} className="min-w-0 space-y-3">
      <label className={check + ' font-semibold'}><input type="checkbox" role="switch" className="size-5" checked={prefs.push_enabled}
        onChange={e=>save({push_enabled: e.target.checked})} />Reminders on all connected devices</label>
      <p className={hint}>{prefs.push_enabled ? (devices && !devices.devices.length ? 'Connect a device below to start receiving reminders.' : 'Switch off to pause delivery everywhere.') : 'Delivery is paused. Your planner still works.'}</p>
      <details>
        <summary className="cursor-pointer py-3 text-sm font-semibold">Categories, timing and quiet hours</summary>
        <div className="mb-4 grid gap-x-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          {categories.map(([name, title]) => <label key={name} className={check}>
            <input type="checkbox" className="size-5 shrink-0" checked={prefs[name]} onChange={e=>save({[name]: e.target.checked})} />{title}
          </label>)}
        </div>
        <Timing prefs={prefs} key={[prefs.reminder_timezone, prefs.quiet_hours_start, prefs.quiet_hours_end].join('/')} save={save} />
      </details>
      <div className="space-y-3 border-t pt-4">
        <h3 className="flex items-center gap-2 font-semibold"><Smartphone className="size-4" aria-hidden />Connected devices</h3>
        <p className={hint}>{states[state]}</p>
        {deviceQuery.isPending && <p role="status">Checking devices…</p>}
        {deviceQuery.isError && <><p className={hint}>Device service unavailable.</p><Button variant="outline" onClick={()=>void deviceQuery.refetch()}>Retry devices</Button></>}
        {devices && !devices.current && (state === 'granted' || state === 'default') && <>
          <label className="field">Device name<Input maxLength={48} value={label} onChange={e=>setLabel(e.target.value)} /></label>
          <ConnectButton disabled={!label.trim()} onConnect={()=>void action(async () => {
            await connectDevice(owner, devices.publicKey, label.trim(), prefs.push_enabled);
            return prefs.push_enabled ? 'Device connected. Send a test to check delivery.' : 'Device connected. Switch on reminders above to start.';
          }, true)} />
        </>}
        {devices?.devices.map(device => <div key={device.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <div className="min-w-0 text-sm">
            <p className="break-words font-medium">{device.label}{device.id === devices.current && ' · This device'}</p>
            <p className="text-xs text-muted-foreground">Connected {new Date(device.seen).toLocaleDateString()}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {device.id === devices.current && <Button disabled={!prefs.push_enabled || state !== 'granted'} variant="outline" onClick={()=>void action(async () =>
              tests[await testDevice(owner, device.id)], true)}>Send test</Button>}
            <Button variant="ghost" aria-label={'Disconnect ' + device.label} onClick={()=>void action(async () => {
              await removeDevice(owner,device.id);
              return 'Device disconnected.';
            }, true)}>Disconnect</Button>
          </div>
        </div>)}
        <p className={hint}>Signing out disconnects this browser. On a shared device, sign out before switching accounts.</p>
      </div>
    </fieldset>}
    {message && <p role={failed ? 'alert' : 'status'} className={'text-sm font-medium ' + (failed ? 'text-destructive' : 'text-primary')}>{message}</p>}
  </section>;
}
