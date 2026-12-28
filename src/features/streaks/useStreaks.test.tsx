import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadError } from '@/lib/recovery';
import { refreshStreaks, useStreaks } from './useStreaks';
import type { Streaks } from './streaks';

const { rpc, read, day } = vi.hoisted(() => ({ rpc: vi.fn(), read: vi.fn(), day: { today: '2027-03-01' } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...args: unknown[]) => { rpc(...args); return { abortSignal: () => args[0] }; } } }));
vi.mock('@/lib/recovery', async original => ({ ...await original<object>(), read }));
vi.mock('@/features/study/useToday', () => ({ useToday: () => day.today }));

const answer = (values: Partial<Streaks> = {}): Streaks =>
  ({ today: day.today, current: 1, best: 1, total: 1, days: [], started: true, waiting: false, milestones: [], ...values });
let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const open = (user = 'a') => renderHook(({ user }) => useStreaks(user), { wrapper, initialProps: { user } });

beforeEach(() => { client = new QueryClient(); rpc.mockClear(); read.mockReset(); day.today = '2027-03-01'; });
afterEach(() => client.clear());

describe('study streaks', () => {
  it('asks once for all who show them, and sends nothing but the time zone', async () => {
    read.mockResolvedValue(answer());
    const first = open();
    await waitFor(() => expect(first.result.current.data).toBeTruthy());
    open();
    expect(rpc.mock.calls).toEqual([['study_summary', { p_zone: Intl.DateTimeFormat().resolvedOptions().timeZone }]]);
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
  it('asks again after the first study of the day only', async () => {
    read.mockResolvedValue(answer());
    const { result } = open();
    await waitFor(() => expect(result.current.data).toBeTruthy());
    read.mockResolvedValue(answer({ current: 2, days: ['2027-03-01'] }));
    act(() => refreshStreaks(client, 'a'));
    await waitFor(() => expect(result.current.data.current).toBe(2));
    act(() => refreshStreaks(client, 'a'));
    expect(read).toHaveBeenCalledTimes(2);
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
  it('remembers what was taken without asking again', async () => {
    read.mockResolvedValue(answer({ started: false, waiting: true, milestones: ['streak:7'] }));
    const { result } = open();
    await waitFor(() => expect(result.current.data).toBeTruthy());
    read.mockResolvedValue({ fresh: ['papers:1'] });
    await act(async () => { expect(await result.current.take(['outcomes:1'])).toEqual(['papers:1']); });
    await waitFor(() => expect(result.current.data)
      .toMatchObject({ started: true, waiting: false, milestones: ['streak:7', 'outcomes:1', 'papers:1'] }));
    expect(read).toHaveBeenCalledTimes(2);
  });
});
