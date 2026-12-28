import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadError } from '@/lib/recovery';
import { claimStudy, forgetClaims } from '@/features/achievements/claims';
import { cancelStreaks, refreshStreaks, useStreaks } from './useStreaks';
import type { Streaks } from './streaks';

const { rpc, read, day } = vi.hoisted(() => ({ rpc: vi.fn(), read: vi.fn(), day: { today: '2027-03-01', zone: 'Europe/Berlin' } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...args: unknown[]) => { rpc(...args); return { abortSignal: () => args[0] }; } } }));
vi.mock('@/lib/recovery', async original => ({ ...await original<object>(), read }));
vi.mock('@/features/study/useToday', () => ({ useToday: () => day.today, useTimeZone: () => day.zone, timeZone: () => day.zone }));
vi.mock('@/features/study/model', async original => ({ ...await original<object>(), dateKey: () => day.today }));

const answer = (values: Partial<Streaks> = {}): Streaks =>
  ({ today: day.today, current: 1, best: 1, total: 1, days: [], started: true, waiting: [], milestones: [], saves: 0, ...values });
let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const open = (user = 'a') => renderHook(({ user }) => useStreaks(user), { wrapper, initialProps: { user } });

beforeEach(() => { client = new QueryClient(); rpc.mockClear(); read.mockReset(); Object.assign(day, { today: '2027-03-01', zone: 'Europe/Berlin' }); });
afterEach(() => { client.clear(); forgetClaims(); });
const later = () => { let send: (value: Streaks) => void; return { promise: new Promise<Streaks>(done => { send = done; }), send: (value: Streaks) => act(async () => { send(value); }) }; };
const save = () => act(async () => { await claimStudy('a', async () => undefined); cancelStreaks(client, 'a'); });

describe('study streaks', () => {
  it('asks once for all who show them, and sends nothing but the time zone', async () => {
    read.mockResolvedValue(answer());
    const first = open();
    await waitFor(() => expect(first.result.current.data).toBeTruthy());
    open();
    expect(rpc.mock.calls).toEqual([['study_summary', { p_zone: 'Europe/Berlin' }]]);
    expect(read).toHaveBeenCalledWith('study_summary', 'a');
  });
  it('is null, not an error, on a server without the functions', async () => {
    read.mockRejectedValue(new ReadError('missing', 404, 'PGRST202'));
    const { result } = open();
    await waitFor(() => expect(result.current.data).toBeNull());
    refreshStreaks(client, 'a');
    expect(read).toHaveBeenCalledTimes(1);
  });
  it('stays unknown after a failure, and recovers', async () => {
    read.mockRejectedValue(new ReadError('refused', 403));
    const { result } = open();
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(result.current.data).toBeUndefined();
    read.mockResolvedValue(answer());
    act(() => refreshStreaks(client, 'a'));
    await waitFor(() => expect(result.current.data).toBeTruthy());
  });
  it('asks again after every study save, because only the server knows its date', async () => {
    read.mockResolvedValue(answer());
    const { result } = open();
    await waitFor(() => expect(result.current.data).toBeTruthy());
    read.mockResolvedValue(answer({ current: 2, days: ['2027-03-01'] }));
    act(() => refreshStreaks(client, 'a'));
    await waitFor(() => expect(result.current.data.current).toBe(2));
    act(() => refreshStreaks(client, 'a'));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
  });
  it.each([['the first', false], ['a later', true]])('drops the answer of %s request from before a save', async (_, loaded) => {
    const before = later(), after = later();
    if (loaded) read.mockResolvedValueOnce(answer({ current: 3 }));
    read.mockReturnValueOnce(before.promise).mockReturnValueOnce(after.promise);
    const { result } = open();
    if (loaded) {
      await waitFor(() => expect(result.current.data).toBeTruthy());
      act(() => refreshStreaks(client, 'a'));
    }
    await waitFor(() => expect(read).toHaveBeenCalledTimes(loaded ? 2 : 1));
    await save();
    act(() => refreshStreaks(client, 'a'));
    // A request of its own, not the answer that is still on its way.
    await waitFor(() => expect(read).toHaveBeenCalledTimes(loaded ? 3 : 2));
    await after.send(answer({ current: 4 }));
    await waitFor(() => expect(result.current.data?.current).toBe(4));
    await before.send(answer({ current: 2 }));
    await act(async () => { await new Promise(done => setTimeout(done, 20)); });
    await waitFor(() => expect(result.current.data).toMatchObject({ current: 4, saves: 1 }));
  });
  it('knows which summaries were asked for before a save', async () => {
    read.mockResolvedValue(answer());
    const { result } = open();
    await waitFor(() => expect(result.current.data?.saves).toBe(0));
    await save();
    expect(result.current.data.saves).toBe(0);
    act(() => refreshStreaks(client, 'a'));
    await waitFor(() => expect(result.current.data.saves).toBe(1));
  });
  it('does not count a save that finished while the summary was on its way', async () => {
    const slow = later();
    read.mockReturnValueOnce(slow.promise);
    const { result } = open();
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    await act(() => claimStudy('a', async () => undefined));
    await slow.send(answer());
    await waitFor(() => expect(result.current.data?.saves).toBe(0));
  });
  it('asks again when the device changes its time zone, and keeps the last answer until then', async () => {
    read.mockResolvedValue(answer({ current: 5 }));
    const { result, rerender } = open();
    await waitFor(() => expect(result.current.data).toBeTruthy());
    day.zone = 'America/New_York';
    rerender({ user: 'a' });
    expect(result.current.data.current).toBe(5);
    await waitFor(() => expect(rpc).toHaveBeenLastCalledWith('study_summary', { p_zone: 'America/New_York' }));
    expect(rpc).toHaveBeenCalledTimes(2);
  });
  it.each([['on the same date', 1, 0], ['while the server is on another date', 2, -1]])('comes back to the app %s', async (_, times, offset) => {
    read.mockResolvedValue(answer({ today: offset ? '2027-02-28' : day.today }));
    const { result } = open();
    await waitFor(() => expect(result.current.data).toBeTruthy());
    await act(async () => { window.dispatchEvent(new Event('visibilitychange')); await new Promise(done => setTimeout(done, 20)); });
    expect(read).toHaveBeenCalledTimes(times);
  });
  it('keeps the last answer over midnight, and never shows one account to another', async () => {
    read.mockResolvedValue(answer({ current: 5 }));
    const { result, rerender } = open();
    await waitFor(() => expect(result.current.data).toBeTruthy());
    read.mockReturnValue(new Promise(() => undefined));
    day.today = '2027-03-02';
    rerender({ user: 'a' });
    expect(result.current.data.current).toBe(5);
    expect(read).toHaveBeenCalledTimes(2);
    rerender({ user: 'b' });
    expect(result.current.data).toBeUndefined();
  });
  it('cannot bring an account back with an answer that arrives after it left', async () => {
    const slow = later();
    read.mockResolvedValueOnce(answer({ current: 9 })).mockReturnValueOnce(slow.promise).mockResolvedValue(answer({ current: 1 }));
    const { result, rerender } = open();
    await waitFor(() => expect(result.current.data).toBeTruthy());
    const { take } = result.current;
    act(() => refreshStreaks(client, 'a'));
    // What signing out does.
    act(() => client.removeQueries({ queryKey: ['streaks', 'a'] }));
    rerender({ user: 'b' });
    await slow.send(answer({ current: 9 }));
    read.mockResolvedValueOnce({ fresh: [] });
    await act(async () => { await take([], ['streak:7'], new AbortController().signal); });
    expect(client.getQueriesData({ queryKey: ['streaks', 'a'] })).toEqual([]);
    await waitFor(() => expect(result.current.data.current).toBe(1));
  });
  it('remembers what was taken without asking again', async () => {
    read.mockResolvedValue(answer({ started: false, best: 7, waiting: ['outcomes:1', 'streak:14'], milestones: ['papers:1'] }));
    const { result } = open();
    await waitFor(() => expect(result.current.data).toBeTruthy());
    read.mockResolvedValue({ fresh: ['outcomes:1'] });
    await act(async () => { expect(await result.current.take(['outcomes:1'], ['outcomes:1', 'papers:1'], new AbortController().signal)).toEqual(['outcomes:1']); });
    expect(rpc).toHaveBeenLastCalledWith('take_milestones', { p_show: ['outcomes:1'], p_device: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    await waitFor(() => expect(result.current.data)
      .toMatchObject({ started: true, waiting: ['streak:14'], milestones: ['papers:1', 'streak:7', 'outcomes:1'] }));
    expect(read).toHaveBeenCalledTimes(2);
  });
});
