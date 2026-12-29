import { act, cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '@/integrations/supabase/client';
import { describeFailure } from '@/lib/recovery';
import { AuthProvider, type AuthContextValue } from './AuthProvider';
import { useAuth } from './useAuth';

// The real sign-in and data clients run here. Only the network is simulated, so repeats of their own would be counted.
const network = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('@/integrations/supabase/client', async () => {
  const { createClient } = await import('@supabase/supabase-js');
  return { supabase: createClient('https://backend.example', 'public-test-key', {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (...args: Parameters<typeof fetch>) => network.fetch(...args) },
  }) };
});

const saved = 'sb-backend-auth-token';
const session = (id: string, expiresIn = 3600) => ({
  access_token: 'token-' + id, refresh_token: 'refresh-' + id, token_type: 'bearer', expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + expiresIn, user: { id, email: id + '@example.com' },
});

type Answer = (owner: string) => Response | Promise<Response>;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const refused = (status: number, code: string, message: string): Answer => () => json(status, { code, message, details: null, hint: null });
const clockLag = refused(401, 'PGRST303', 'JWT issued at future');
const serverError = refused(500, '', 'Fixture failure');
const lost: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
const silent: Answer = () => new Promise(() => undefined);
const after = (ms: number, answer: Answer): Answer => owner =>
  new Promise<void>(done => { setTimeout(done, ms); }).then(() => answer(owner));
const row: Answer = owner => json(200, [{ user_id: owner, display_name: 'Name of ' + owner }]);

/** Answers for the profile requests in order. Later requests succeed. */
let answers: Answer[];
let asked: { owner: string; token: string; signal?: AbortSignal | null }[];
let online: boolean;
let auth: AuthContextValue;
let client: QueryClient;

function Reader() {
  auth = useAuth();
  return null;
}
function open(readers = 1) {
  return render(<QueryClientProvider client={client}>
    <AuthProvider>{Array.from({ length: readers }, (_, i) => <Reader key={i} />)}</AuthProvider>
  </QueryClientProvider>);
}
// React renders at the end of each act, so time passes in steps.
async function pass(ms: number) {
  for (let left = ms; left > 0;) {
    const step = Math.min(left, ms > 10_000 ? 500 : 20);
    await act(async () => { await vi.advanceTimersByTimeAsync(step); });
    left -= step;
  }
}
const start = async (...first: Answer[]) => { answers = first; const view = open(); await pass(200); return view; };

// The client starts on real time, before the clock is simulated.
beforeAll(() => supabase.auth.initialize());

beforeEach(() => {
  vi.useFakeTimers();
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  asked = [];
  answers = [];
  client = new QueryClient();
  localStorage.setItem(saved, JSON.stringify(session('first')));
  network.fetch.mockReset().mockImplementation((input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/logout')) return Promise.resolve(new Response(null, { status: 204 }));
    if (url.searchParams.get('grant_type') === 'password') return Promise.resolve(json(200, session('second')));
    if (url.searchParams.get('grant_type') === 'refresh_token') return lost('');
    const headers = new Headers(init.headers);
    const owner = url.searchParams.get('user_id')!.slice(3);
    asked.push({ owner, token: headers.get('authorization')!.slice(7), signal: init.signal });
    const answer = (answers.shift() ?? row)(owner);
    return new Promise<Response>((resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      Promise.resolve(answer).then(async response => {
        // One row is returned bare or in a list, depending on what the client asks for.
        if (!headers.get('accept')?.includes('vnd.pgrst.object') || !response.ok) return resolve(response);
        const [only] = await response.json();
        resolve(only ? json(200, only) : json(406, { code: 'PGRST116', message: 'No rows', details: null, hint: null }));
      }, reject);
    });
  });
});

afterEach(async () => {
  cleanup();
  await vi.advanceTimersByTimeAsync(120_000);
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('loading the profile', () => {
  it('asks once when the first request succeeds', async () => {
    await start();
    expect(auth.profile?.display_name).toBe('Name of first');
    await pass(120_000);
    expect(asked).toHaveLength(1);
    expect(auth.profileError).toBeNull();
  });

  it.each([
    ['a server clock that lags behind', clockLag], ['a server error', serverError],
    ['a timeout', refused(408, '', 'Timeout')], ['rate limiting', refused(429, '', 'Slow down')],
    ['a gateway page', () => new Response('<html>Bad gateway</html>', { status: 502 })],
    ['a service that is starting', refused(503, 'PGRST002', 'Schema cache')], ['a lost connection', lost],
  ] as [string, Answer][])('recovers by itself from %s', async (_, failure) => {
    await start(failure);
    expect(auth).toMatchObject({ profile: null, profileLoading: true, profileError: null });
    await pass(3_000);
    expect(auth.profile?.display_name).toBe('Name of first');
    expect(auth.profileError).toBeNull();
    expect(asked).toHaveLength(2);
  });

  it.each([['server errors', serverError], ['an unavailable service', refused(503, '', 'x')], ['a lost connection', lost]] as [string, Answer][],
  )('stops after two attempts with %s, keeps the sign-in and leaves the rest to the student', async (_, failure) => {
    await start(failure, failure);
    await pass(3_000);
    expect(auth.profileError).not.toBeNull();
    expect(auth.profileLoading).toBe(false);
    await pass(120_000);
    expect(asked).toHaveLength(2);
    expect(auth.user?.id).toBe('first');
    expect(localStorage.getItem(saved)).toContain('token-first');

    void auth.refreshProfile();
    await pass(200);
    expect(auth.profile?.display_name).toBe('Name of first');
    expect(auth.profileError).toBeNull();
    expect(asked).toHaveLength(3);
  });

  it('reports a missing connection at once instead of repeating', async () => {
    online = false;
    await start(lost, lost);
    expect(auth.profileError).not.toBeNull();
    await pass(120_000);
    expect(asked).toHaveLength(1);
  });

  it('waits for a slow answer without asking twice', async () => {
    await start(after(14_000, row));
    expect(auth.profileLoading).toBe(true);
    await pass(14_000);
    expect(auth.profile?.display_name).toBe('Name of first');
    expect(asked).toHaveLength(1);
  });

  it('gives up on a request that is never answered and tries once more', async () => {
    await start(silent);
    await pass(20_000);
    expect(asked).toHaveLength(2);
    expect(asked[0].signal?.aborted).toBe(true);
    expect(auth.profile?.display_name).toBe('Name of first');
  });

  it('ends the wait when no request is ever answered', async () => {
    await start(silent, silent);
    await pass(40_000);
    expect(auth.profileLoading).toBe(false);
    expect(auth.profileError).not.toBeNull();
    expect(asked).toHaveLength(2);
    expect(asked.every(request => request.signal?.aborted)).toBe(true);
  });

  it.each([
    ['a rejected sign-in', refused(401, 'PGRST301', 'No suitable key or wrong key type')],
    ['a different error with the clock message', refused(401, 'PGRST301', 'JWT issued at future')],
    ['an unclassified refusal', refused(401, '', 'JWT issued at future')],
    ['an expired sign-in', refused(401, 'PGRST303', 'JWT expired')],
    ['a missing permission', refused(403, '42501', 'permission denied for table profiles')],
    ['a missing endpoint', refused(404, '', 'Not found')],
  ] as [string, Answer][])('doesn’t repeat a request refused for %s', async (_, refusal) => {
    await start(refusal);
    expect(auth.profileError).not.toBeNull();
    await pass(120_000);
    expect(asked).toHaveLength(1);
    expect(auth.user?.id).toBe('first');
  });

  it('tells a missing profile from a failed request and asks once', async () => {
    await start(() => json(200, []));
    expect(auth).toMatchObject({ profile: null, profileLoading: false });
    expect(auth.profileError).not.toBeNull();
    await pass(120_000);
    expect(asked).toHaveLength(1);
  });

  it('never caches a different student’s profile under the signed-in account', async () => {
    await start(() => row('second'));
    await pass(3_000);
    expect(auth.profile).toBeNull();
    expect(auth.profileError).not.toBeNull();
    expect(client.getQueryData(['profile', 'first'])).toBeUndefined();
    expect(asked).toHaveLength(1);
  });

  it('does not start a new pair of attempts just because the tab regains focus', async () => {
    await start(lost, lost);
    await pass(3_000);
    expect(auth.profileError).not.toBeNull();
    await act(async () => { client.getQueryCache().onFocus(); });
    await pass(3_000);
    expect(asked).toHaveLength(2);
    expect(auth.profileError).not.toBeNull();
  });

  it('never asks as a guest while the sign-in can’t be renewed', async () => {
    await start();
    localStorage.setItem(saved, JSON.stringify(session('first', -60)));
    void auth.refreshProfile();
    await pass(60_000);
    expect(asked.map(request => request.token)).toEqual(['token-first']);
    expect(auth.profileError).not.toBeNull();
    expect(auth.profile?.display_name).toBe('Name of first');
    expect(auth.user?.id).toBe('first');
  });

  it('looks once more when another tab’s sign-in reaches this tab’s storage late', async () => {
    await start();
    localStorage.removeItem(saved);
    void auth.refreshProfile();
    await pass(1_000);
    expect(auth.profileError).toBeNull();
    localStorage.setItem(saved, JSON.stringify(session('first')));
    await pass(1_000);
    expect(asked.map(request => request.token)).toEqual(['token-first', 'token-first']);
    expect(auth.profileError).toBeNull();
  });

  it.each([['is gone', null], ['belongs to someone else', session('second')]])(
    'refuses and never asks when the saved sign-in %s', async (_, other) => {
      await start();
      if (other) localStorage.setItem(saved, JSON.stringify(other)); else localStorage.removeItem(saved);
      void auth.refreshProfile();
      await pass(60_000);
      expect(asked).toHaveLength(1);
      expect(describeFailure([auth.profileError!])).toBe('sign-in');
    });

  it('stops when the student signs out between the two attempts', async () => {
    await start(serverError);
    await act(async () => { await auth.signOut(); });
    await pass(120_000);
    expect(asked).toHaveLength(1);
    expect(auth).toMatchObject({ user: null, profile: null, profileLoading: false, profileError: null });
  });

  it('drops a pending request when the student signs out', async () => {
    await start(after(5_000, row));
    await act(async () => { await auth.signOut(); });
    expect(asked[0].signal?.aborted).toBe(true);
    await pass(60_000);
    expect(auth).toMatchObject({ user: null, profile: null, profileLoading: false, profileError: null });
    expect(client.getQueryCache().findAll({ queryKey: ['profile', 'first'] })).toEqual([]);
  });

  it('takes the streaks of the account that leaves along, also those still on their way', async () => {
    await start(row);
    let answer: (days: number) => void;
    client.setQueryData(['streaks', 'first', 'yesterday'], 5);
    const pending = client.fetchQuery({ queryKey: ['streaks', 'first', 'today'], queryFn: () => new Promise(done => { answer = done; }) }).catch(() => undefined);
    await act(async () => { await supabase.auth.signInWithPassword({ email: 'second@example.com', password: 'Fixture-only-1' }); });
    expect(client.getQueryCache().findAll({ queryKey: ['streaks'] })).toEqual([]);
    answer(6);
    await pending;
    expect(client.getQueryCache().findAll({ queryKey: ['streaks'] })).toEqual([]);
  });

  it.each([['between the two attempts', serverError], ['during a pending request', after(5_000, row)]] as [string, Answer][],
  )('shows only the new account after a switch %s', async (_, first) => {
    const names: (string | null | undefined)[] = [];
    await start(first);
    await act(async () => { await supabase.auth.signInWithPassword({ email: 'second@example.com', password: 'Fixture-only-1' }); });
    for (let i = 0; i < 100; i++) { await pass(100); if (auth.profile) names.push(auth.profile.display_name); }
    expect(new Set(names)).toEqual(new Set(['Name of second']));
    expect(asked.map(request => request.owner)).toEqual(['first', 'second']);
    expect(asked[1].token).toBe('token-second');
    expect(client.getQueryCache().findAll({ queryKey: ['profile', 'first'] })).toEqual([]);
  });

  it.each([['during a request', silent, true], ['between the two attempts', serverError, false]] as [string, Answer, boolean][],
  )('stops when the app closes %s', async (_, first, pending) => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = await start(first);
    view.unmount();
    await pass(120_000);
    expect(asked).toHaveLength(1);
    if (pending) expect(asked[0].signal?.aborted).toBe(true);
    expect(errors).not.toHaveBeenCalled();
  });

  it('shares one request between all readers and repeated retries', async () => {
    answers = [after(1_000, serverError), after(1_000, row), after(1_000, row)];
    open(3);
    await pass(200);
    for (let i = 0; i < 15; i++) { void auth.refreshProfile(); await pass(200); }
    await pass(5_000);
    expect(asked).toHaveLength(2);

    for (let i = 0; i < 4; i++) { void auth.refreshProfile(); await pass(200); }
    await pass(5_000);
    expect(asked).toHaveLength(3);
  });
});

describe('a saved sign-in at the start', () => {
  it('goes to the guest pages when nothing is saved', async () => {
    localStorage.clear();
    await start();
    expect(auth).toMatchObject({ user: null, loading: false });
    expect(asked).toHaveLength(0);
  });

  it('is not shown as signed out while it can’t be renewed', async () => {
    localStorage.setItem(saved, JSON.stringify(session('first', -60)));
    await start();
    await pass(60_000);
    expect(auth).toMatchObject({ user: null, loading: true });
    expect(localStorage.getItem(saved)).toContain('token-first');
  });
});
