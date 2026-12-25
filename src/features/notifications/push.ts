import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';

type Device = {id: string; label: string; seen: string};
type DeviceInfo = {publicKey: string; devices: Device[]};
type Binding = {owner: string; id: string; enabled: boolean; fingerprint: string};
export type Preferences = Pick<Tables<'notification_preferences'>,
  'push_enabled' | 'study_reminders' | 'task_reminders' | 'exam_reminders' |
  'deadline_reminders' | 'daily_summary' | 'overdue_digest' | 'lead_minutes' |
  'quiet_hours_start' | 'quiet_hours_end' | 'reminder_timezone'>;
const fields = 'push_enabled, study_reminders, task_reminders, exam_reminders, deadline_reminders, daily_summary, overdue_digest, lead_minutes, quiet_hours_start, quiet_hours_end, reminder_timezone' as const;
const cacheName = 'sbh-device-v1';
const slot = '/__sbh-reminder-binding';

export function permission() {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && !(navigator as Navigator & {standalone?: boolean}).standalone &&
      !window.matchMedia('(display-mode: standalone)').matches) return 'install';
  if (!window.isSecureContext || !('serviceWorker' in navigator) || !('caches' in window) ||
      !('PushManager' in window) || !('Notification' in window) ||
      typeof Notification.requestPermission !== 'function') return 'unsupported';
  return Notification.permission;
}

export class ReminderError extends Error {}

async function sessionFor(owner: string) {
  const {data: {session}} = await supabase.auth.getSession();
  if (!session || session.user.id !== owner) throw new ReminderError('Your session changed. Sign in again.');
  return session;
}

async function request<T>(owner: string, action: string, payload: Record<string, unknown> = {}) {
  const session = await sessionFor(owner);
  const {data, error} = await supabase.functions.invoke<T>('study-reminders', {
    body: {action, ...payload}, timeout: action === 'revoke' ? 3500 : 18000,
    headers: {Authorization: 'Bearer ' + session.access_token},
  });
  if (error?.context?.status === 429) throw new ReminderError(action === 'test'
    ? 'Wait a minute before testing again. Check that reminders are on.'
    : 'Check the eight-device limit, or wait an hour before trying again.');
  if (error?.context?.status === 409) throw new ReminderError('This subscription expired. Connect this device again.');
  if (error || !data) throw new ReminderError('Device service unavailable. Check your connection and try again.');
  return data;
}

export async function getPreferences(owner: string): Promise<Preferences> {
  const {data, error} = await supabase.from('notification_preferences').select(fields).eq('user_id', owner).single();
  if (error) throw error;
  return data;
}

export async function savePreferences(owner: string, changes: Partial<Preferences>) {
  const {data, error} = await supabase.from('notification_preferences').update(changes)
    .eq('user_id', owner).select(fields).single();
  if (error) throw new ReminderError('Couldn’t save. Check the time zone, quiet hours and your connection.');
  const local = await readBinding();
  if (local?.owner === owner && local.enabled !== data.push_enabled) {
    await writeBinding({...local, enabled: data.push_enabled}).catch(() => undefined);
    if (!data.push_enabled) await closeAlerts(local.id).catch(() => undefined);
  }
  return data;
}

// Cache only a local consent marker. Raw endpoints, session tokens and subscription keys stay out.
async function readBinding(): Promise<Binding | undefined> {
  try {
    if (!('caches' in window) || !(await caches.has(cacheName))) return;
    const response = await (await caches.open(cacheName)).match(slot);
    if (response) return await response.json();
  } catch { /* Storage can be unavailable in restricted browser profiles. */ }
}

async function writeBinding(binding: Binding) {
  await sessionFor(binding.owner);
  await (await caches.open(cacheName)).put(slot, new Response(JSON.stringify(binding)));
}

async function registration() {
  if (!navigator.serviceWorker) return;
  return navigator.serviceWorker.getRegistration('/');
}

async function closeAlerts(id: string) {
  const worker = await registration();
  if (!worker?.getNotifications) return;
  for (const alert of await worker.getNotifications()) {
    if (alert.data?.device === id) alert.close();
  }
}

async function forget(binding: Binding) {
  const current = await readBinding();
  if (current?.id !== binding.id || current.owner !== binding.owner) return;
  await (await caches.open(cacheName)).delete(slot);
  await closeAlerts(binding.id).catch(() => undefined);
  const worker = await registration();
  const subscription = await worker?.pushManager?.getSubscription();
  if (subscription) await subscription.unsubscribe();
}

const revoke = (owner: string, id: string) => request(owner, 'revoke', {id});

export async function removeDevice(owner: string, id: string) {
  const local = await readBinding();
  if (local?.owner === owner && local.id === id) await forget(local).catch(() => undefined);
  await revoke(owner, id);
}

export async function signOutDevice(owner: string) {
  const local = await readBinding();
  if (local?.owner !== owner) return;
  // Remove consent even if the browser is offline and the server cannot be reached.
  await Promise.race([
    Promise.allSettled([forget(local), revoke(owner, local.id)]),
    new Promise(resolve => setTimeout(resolve, 2500)),
  ]);
}

async function fingerprint(subscription: PushSubscription) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(subscription.endpoint));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

const info = (owner: string) => request<DeviceInfo>(owner, 'info');
export async function getDevices(owner: string) {
  const [local, remote] = await Promise.all([readBinding(), info(owner)]);
  const current = local?.owner === owner && permission() === 'granted' ? local.id : undefined;
  return {...remote, current: remote.devices.find(d => d.id === current)?.id};
}

async function bind(owner: string, subscription: PushSubscription, label: string, enabled: boolean) {
  const hash = await fingerprint(subscription);
  const {id} = await request<{id: string}>(owner, 'register', {subscription: subscription.toJSON(), label});
  try {
    await writeBinding({owner, id, fingerprint: hash, enabled});
    return id;
  } catch {
    await revoke(owner, id).catch(() => undefined);
    throw new ReminderError('Allow browser storage and sign in again before connecting.');
  }
}

function applicationKey(key: string) {
  const encoded = key.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '=')), c => c.charCodeAt(0));
}

export async function connectDevice(owner: string, key: string, label: string, enabled: boolean) {
  const state = permission();
  const answer = state === 'default' ? await Notification.requestPermission() : state;
  if (answer !== 'granted') throw new ReminderError('Permission was not granted. You can keep using your planner.');
  const worker = await registration();
  if (!worker?.active || !worker.pushManager) throw new ReminderError('Save your work, finish any app update and reload to connect.');
  await sessionFor(owner);
  const previous = await readBinding();
  if (previous) await forget(previous);
  const old = await worker.pushManager.getSubscription();
  if (old && !(await old.unsubscribe())) throw new ReminderError('Remove the previous browser subscription and try again.');
  let sub: PushSubscription;
  try {
    sub = await worker.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: applicationKey(key)});
    const id = await bind(owner, sub, label, enabled);
    if (previous?.owner === owner && previous.id !== id) await revoke(owner, previous.id).catch(() => undefined);
    return id;
  } catch (error) {
    await sub?.unsubscribe().catch(() => undefined);
    if (error instanceof ReminderError) throw error;
    throw new ReminderError('This browser couldn’t connect to its push service. Check device notifications and try again.');
  }
}

export async function testDevice(owner: string, id: string) {
  const {result} = await request<{result: 'accepted' | 'expired' | 'rejected' | 'retry'}>(owner, 'test', {id});
  if (result === 'expired') {
    const local = await readBinding();
    if (local?.owner === owner && local.id === id) await forget(local).catch(() => undefined);
  }
  return result;
}

// An expired sign-in that can't be refreshed offline is reported as no session, but it stays saved.
// That is not a sign-out, so keep the student's consent until the server can answer.
async function signInUnverified(owner: string) {
  const {data: {session}, error} = await supabase.auth.getSession();
  return session?.user.id === owner || isAuthRetryableFetchError(error);
}

// Run on auth transitions and browser renewal, never from a timer or a service-worker session.
export async function reconcileDevice(owner?: string) {
  const local = await readBinding();
  if (!local) return;
  if (!owner && await signInUnverified(local.owner)) return;
  if (local.owner !== owner) return forget(local);
  if (permission() !== 'granted') return removeDevice(owner, local.id);
  const worker = await registration();
  if (!worker?.pushManager) return;
  const [config, preferences, subscription] = await Promise.all([
    info(owner), getPreferences(owner), worker.pushManager.getSubscription(),
  ]);
  const device = config.devices.find(d => d.id === local.id);
  if (!device) return forget(local); // A remotely revoked browser must stay disconnected.
  if ((await readBinding())?.id !== local.id) return;
  if (preferences.push_enabled !== local.enabled) {
    await writeBinding({...local, enabled: preferences.push_enabled});
    if (!preferences.push_enabled) await closeAlerts(local.id);
  }
  if (!preferences.push_enabled) return;
  if (subscription && local.fingerprint === await fingerprint(subscription)) return;
  // Renew an existing opt-in only when the browser still grants permission.
  const next = subscription ?? await worker.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: applicationKey(config.publicKey),
  });
  if ((await readBinding())?.id !== local.id || permission() !== 'granted') return;
  const id = await bind(owner, next, device.label, true);
  if (id !== device.id) await revoke(owner, device.id);
}

export function watchDevice(owner?: string) {
  let running = false;
  const update = () => {
    if (running || document.hidden) return;
    running = true;
    void reconcileDevice(owner).catch(() => undefined).finally(() => { running = false; });
  };
  const message = (event: MessageEvent) => {
    if (event.data?.type === 'SBH_SUBSCRIPTION_CHANGED') update();
  };
  // Clear a previous user's binding even if a different tab signs out.
  if (!owner || document.hidden) void reconcileDevice(owner).catch(() => undefined);
  else update();
  navigator.serviceWorker?.addEventListener('message', message);
  document.addEventListener('visibilitychange', update);
  return () => {
    navigator.serviceWorker?.removeEventListener('message', message);
    document.removeEventListener('visibilitychange', update);
  };
}
