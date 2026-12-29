import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadError } from '@/lib/recovery';
import { endVisit, noteSave } from '@/features/achievements/saves';
import { cancelStreaks, refreshStreaks, useStreaks } from './useStreaks';
import type { Streaks } from './streaks';

const { sent, read, day } = vi.hoisted(() => ({ sent: [] as unknown[], read: vi.fn(), day: { today: '2027-03-01', zone: 'Europe/Berlin' } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...args: unknown[]) => {
  const request = { setHeader: (...header: string[]) => { sent.push([...args, ...header]); return request; }, abortSignal: () => args[0] };
  return request;
} } }));
vi.mock('@/lib/recovery', async original => ({ ...await original<object>(), read }));
vi.mock('@/features/study/useToday', async original => ({ ...await original<object>(), useToday: () => day.today, useTimeZone: () => day.zone }));
vi.mock('@/features/study/model', async original => ({ ...await original<object>(), dateKey: () => day.today }));

const answer = (values: Partial<Streaks> = {}): Streaks => ({ today: day.today, current: 1, best: 1, total: 1, days: [], milestones: {}, ...values });
let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const open = (user = 'a') => renderHook(({ user }) => useStreaks(user), { wrapper, initialProps: { user } });
const from = (zone: string) => ['study_summary', 'x-time-zone', zone];

beforeEach(() => { client = new QueryClient(); sent.length = 0; read.mockReset(); Object.assign(day, { today: '2027-03-01', zone: 'Europe/Berlin' }); });
afterEach(() => { client.clear(); endVisit(); vi.useRealTimers(); });
const later = () => { let send: (value: Streaks) => void; return { promise: new Promise<Streaks>(done => { send = done; }), send: (value: Streaks) => act(async () => { send(value); }) }; };
const save = (time: string) => act(async () => { await noteSave(Promise.resolve(time), String); cancelStreaks(client, 'a'); });
const pause = () => act(async () => { await new Promise(done => setTimeout(done, 20)); });

describe('study streaks', () => {
  it('asks once for all who show them, and sends nothing but the time zone', async () => {
    read.mockResolvedValue(answer());
    const first = open();
    await waitFor(() => expect(first.result.current.streaks).toBeTruthy());
    open();
    expect(sent).toEqual([from('Europe/Berlin')]);
    expect(read).toHaveBeenCalledWith('study_summary', 'a');
  });
  it('is null, not an error, on a server without the functions, and notices when it gets them', async () => {
    read.mockRejectedValueOnce(new ReadError('missing', 404, 'PGRST202')).mockResolvedValue(answer({ current: 3 }));
    const { result } = open();
    await waitFor(() => expect(result.current.answer).toEqual({ streaks: null, saves: [] }));
    act(() => refreshStreaks(client, 'a'));
    await waitFor(() => expect(result.current.streaks.current).toBe(3));
  });
  it('stays unknown after a refusal, and recovers', async () => {
    read.mockRejectedValue(new ReadError('refused', 403));
    const { result } = open();
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.answer).toBeUndefined();
    read.mockResolvedValue(answer());
    act(() => refreshStreaks(client, 'a'));
    await waitFor(() => expect(result.current.streaks).toBeTruthy());
  });
  it('asks again after every study save, because only the server knows its date', async () => {
    read.mockResolvedValue(answer());
    const { result } = open();
    await waitFor(() => expect(result.current.streaks).toBeTruthy());
    read.mockResolvedValue(answer({ current: 2, days: ['2027-03-01'] }));
    act(() => refreshStreaks(client, 'a'));
    await waitFor(() => expect(result.current.streaks.current).toBe(2));
    act(() => refreshStreaks(client, 'a'));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
  });
  it.each([['the first', false], ['a later', true]])('drops the answer of %s request from before a save', async (_, loaded) => {
    const before = later(), after = later();
    if (loaded) read.mockResolvedValueOnce(answer({ current: 3 }));
    read.mockReturnValueOnce(before.promise).mockReturnValueOnce(after.promise);
    const { result } = open();
    if (loaded) {
      await waitFor(() => expect(result.current.streaks).toBeTruthy());
      act(() => refreshStreaks(client, 'a'));
    }
    await waitFor(() => expect(read).toHaveBeenCalledTimes(loaded ? 2 : 1));
    await save('1');
    act(() => refreshStreaks(client, 'a'));
    // A request of its own, not the answer that is still on its way.
    await waitFor(() => expect(read).toHaveBeenCalledTimes(loaded ? 3 : 2));
    await after.send(answer({ current: 4 }));
    await waitFor(() => expect(result.current.streaks?.current).toBe(4));
    await before.send(answer({ current: 2 }));
    await pause();
    expect(result.current.answer).toMatchObject({ streaks: { current: 4 }, saves: ['1'] });
  });
  it('says which saves an answer covers: those that were finished when it was asked for', async () => {
    const slow = later();
    read.mockResolvedValueOnce(answer()).mockReturnValueOnce(slow.promise).mockResolvedValue(answer());
    const { result } = open();
    await waitFor(() => expect(result.current.answer?.saves).toEqual([]));
    await save('1');
    expect(result.current.answer.saves).toEqual([]);
    act(() => refreshStreaks(client, 'a'));
    await act(() => noteSave(Promise.resolve('2'), String));
    await slow.send(answer());
    await waitFor(() => expect(result.current.answer.saves).toEqual(['1']));
    act(() => refreshStreaks(client, 'a'));
    await waitFor(() => expect(result.current.answer.saves).toEqual(['1', '2']));
  });
  it('makes up for lost answers by itself once a minute, without a sign of it, and only while they are lost', async () => {
    vi.useFakeTimers();
    const wait = (time: number) => act(async () => { await vi.advanceTimersByTimeAsync(time); });
    read.mockRejectedValue(new ReadError('lost'));
    const { result } = open();
    expect(result.current.pending).toBe(true);
    await save('1');
    act(() => refreshStreaks(client, 'a'));
    await wait(2_000);
    expect([read.mock.calls.length, result.current.pending]).toEqual([3, false]); // The one that the save cancelled, and two attempts.
    await wait(60_100);
    expect([read.mock.calls.length, result.current.pending]).toEqual([4, false]);
    await wait(2_000);
    expect(read).toHaveBeenCalledTimes(5);
    read.mockResolvedValue(answer({ current: 7 }));
    await wait(60_000);
    expect(result.current.answer).toMatchObject({ streaks: { current: 7 }, saves: ['1'] });
    await wait(600_000);
    expect(read).toHaveBeenCalledTimes(6);
  });
  it('does not repeat a refusal', async () => {
    vi.useFakeTimers();
    read.mockRejectedValue(new ReadError('refused', 403));
    open();
    await act(async () => { await vi.advanceTimersByTimeAsync(300_000); });
    expect(read).toHaveBeenCalledTimes(1);
  });
  it('asks for the zone that the device is in, keeps the last answer until then, and never mixes two zones', async () => {
    read.mockResolvedValue(answer({ current: 5 }));
    const { result, rerender } = open();
    await waitFor(() => expect(result.current.streaks).toBeTruthy());
    const slow = later();
    read.mockReturnValueOnce(slow.promise);
    day.zone = 'America/New_York';
    rerender({ user: 'a' });
    expect(result.current.streaks.current).toBe(5);
    await slow.send(answer({ current: 6 }));
    await waitFor(() => expect(result.current.streaks.current).toBe(6));
    // Back within the time for which an answer is kept: no question, and its own answer.
    day.zone = 'Europe/Berlin';
    rerender({ user: 'a' });
    expect(result.current.streaks.current).toBe(5);
    expect(sent).toEqual([from('Europe/Berlin'), from('America/New_York')]);
    // After a save both are out of date, so each is asked for again where it is needed.
    read.mockResolvedValue(answer({ current: 7 }));
    act(() => refreshStreaks(client, 'a'));
    await waitFor(() => expect(result.current.streaks.current).toBe(7));
    day.zone = 'America/New_York';
    rerender({ user: 'a' });
    await waitFor(() => expect(sent).toHaveLength(4));
    expect(sent.slice(2)).toEqual([from('Europe/Berlin'), from('America/New_York')]);
  });
  it.each([['on the same date', 1, 0], ['while the server is on another date', 2, -1]])('comes back to the app %s', async (_, times, offset) => {
    read.mockResolvedValue(answer({ today: offset ? '2027-02-28' : day.today }));
    const { result } = open();
    await waitFor(() => expect(result.current.streaks).toBeTruthy());
    await act(async () => { window.dispatchEvent(new Event('visibilitychange')); await new Promise(done => setTimeout(done, 20)); });
    expect(read).toHaveBeenCalledTimes(times);
  });
  it('keeps the last answer over midnight, and never shows one account to another', async () => {
    read.mockResolvedValue(answer({ current: 5 }));
    const { result, rerender } = open();
    await waitFor(() => expect(result.current.streaks).toBeTruthy());
    read.mockReturnValue(new Promise(() => undefined));
    day.today = '2027-03-02';
    rerender({ user: 'a' });
    expect(result.current.streaks.current).toBe(5);
    expect(read).toHaveBeenCalledTimes(2);
    rerender({ user: 'b' });
    expect(result.current.answer).toBeUndefined();
  });
  it('cannot bring an account back with an answer that arrives after it left', async () => {
    const slow = later();
    read.mockResolvedValueOnce(answer({ current: 9 })).mockReturnValueOnce(slow.promise).mockResolvedValue(answer({ current: 1 }));
    const { result, rerender } = open();
    await waitFor(() => expect(result.current.streaks).toBeTruthy());
    act(() => refreshStreaks(client, 'a'));
    // What signing out does.
    act(() => client.removeQueries({ queryKey: ['streaks', 'a'] }));
    rerender({ user: 'b' });
    await slow.send(answer({ current: 9 }));
    // A save of the account that left can end now, and refreshes what it changed.
    act(() => { cancelStreaks(client, 'a'); refreshStreaks(client, 'a'); });
    await pause();
    expect(client.getQueriesData({ queryKey: ['streaks', 'a'] })).toEqual([]);
    await waitFor(() => expect(result.current.streaks.current).toBe(1));
  });
});
