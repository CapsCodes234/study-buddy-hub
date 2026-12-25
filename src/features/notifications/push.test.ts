import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '@/integrations/supabase/client';
import { reconcileDevice } from './push';

// The real auth client decides what a failed refresh means. Only the network is simulated.
const backend = vi.hoisted(() => ({fetch: vi.fn()}));
vi.mock('@/integrations/supabase/client', async () => {
  const {createClient} = await import('@supabase/supabase-js');
  return {supabase: createClient('https://backend.example', 'public-test-key', {
    auth: {persistSession: true, autoRefreshToken: false, detectSessionInUrl: false},
    global: {fetch: (...args: Parameters<typeof fetch>) => backend.fetch(...args)},
  })};
});

const savedSession = 'sb-backend-auth-token';
const slot = '/__sbh-reminder-binding';
const unsubscribe = vi.fn(async () => true);
let stored: Map<string, string>;

function saveSession(owner: string, expiresIn: number) {
  localStorage.setItem(savedSession, JSON.stringify({
    access_token: 'synthetic', refresh_token: crypto.randomUUID(), token_type: 'bearer', expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + expiresIn, user: {id: owner},
  }));
}

async function settle<T>(work: Promise<T>) {
  await vi.advanceTimersByTimeAsync(60_000); // The auth client retries a failed refresh for up to 30 seconds.
  return work;
}

// The app hears about the session from the auth client before it reconciles this device.
async function openSignedOut() {
  expect((await settle(supabase.auth.getSession())).data.session).toBeNull();
  await settle(reconcileDevice());
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  unsubscribe.mockClear();
  backend.fetch.mockReset();
  stored = new Map([[slot, JSON.stringify({owner: 'student', id: 'device', enabled: true, fingerprint: 'x'})]]);
  vi.stubGlobal('caches', {
    has: async () => stored.size > 0,
    open: async () => ({
      match: async (key: string) => stored.has(key) ? new Response(stored.get(key)) : undefined,
      delete: async (key: string) => stored.delete(key),
    }),
  });
  Object.defineProperty(navigator, 'serviceWorker', {configurable: true, value: {
    getRegistration: async () => ({
      getNotifications: async () => [], pushManager: {getSubscription: async () => ({unsubscribe})},
    }),
  }});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('reminder consent when the app reports no session', () => {
  it.each([
    ['offline', async () => { throw new TypeError('Failed to fetch'); }],
    ['during a backend outage', async () => new Response('{}', {status: 503})],
  ])('keeps this device connected %s while the student is still signed in', async (_, respond) => {
    saveSession('student', -600);
    backend.fetch.mockImplementation(respond);
    await openSignedOut();
    expect(localStorage.getItem(savedSession)).not.toBeNull();
    expect(stored.has(slot)).toBe(true);
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it('clears this device after a sign-out in another tab', async () => {
    await openSignedOut();
    expect(stored.has(slot)).toBe(false);
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it('clears this device when the server rejects the saved sign-in', async () => {
    saveSession('student', -600);
    backend.fetch.mockImplementation(async () => new Response(
      JSON.stringify({code: 'refresh_token_not_found', message: 'Invalid Refresh Token'}),
      {status: 400, headers: {'content-type': 'application/json'}},
    ));
    await openSignedOut();
    expect(localStorage.getItem(savedSession)).toBeNull();
    expect(stored.has(slot)).toBe(false);
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it.each([undefined, 'another'])('clears a previous account’s device when another account signs in (%s)', async owner => {
    saveSession('another', 3600);
    await settle(reconcileDevice(owner));
    expect(stored.has(slot)).toBe(false);
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});
