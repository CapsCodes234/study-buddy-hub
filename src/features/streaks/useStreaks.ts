import { useCallback } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { streakGoalsOf } from '@/features/achievements/achievements';
import { studySaves } from '@/features/achievements/claims';
import { dateKey } from '@/features/study/model';
import { timeZone, useTimeZone, useToday } from '@/features/study/useToday';
import { oneRetry, read, ReadError, withTimeLimit } from '@/lib/recovery';
import type { AskMilestones, Streaks } from './streaks';

/** Lets the server give this tab the same answer again if the first one was lost. It means nothing outside this visit. */
const device = crypto.randomUUID();

/**
 * Null means that this server doesn't count study days, before the database change or after it was undone.
 * Everything else about the app works without them.
 */
async function load(user: string, signal: AbortSignal): Promise<Streaks | null> {
  const saves = studySaves(user);
  try {
    const summary = await withTimeLimit(signal, limited => read(supabase.rpc('study_summary', { p_zone: timeZone() }).abortSignal(limited), user));
    return { ...summary as Omit<Streaks, 'saves'>, saves };
  } catch (error) {
    if (error instanceof ReadError && error.code === 'PGRST202') return null;
    throw error;
  }
}

/** One query for the header, the dashboard and the celebrations. A new day or time zone on the device asks again. */
export function useStreaks(user: string, enabled = true) {
  const client = useQueryClient();
  const today = useToday();
  const zone = useTimeZone();
  const { data, isPending } = useQuery({
    queryKey: ['streaks', user, today, zone],
    queryFn: ({ signal }) => load(user, signal),
    enabled: enabled && !!user,
    // While the device and the server don't agree on the date, one of them is about to change it.
    staleTime: ({ state }) => state.data && state.data.today !== dateKey() ? 0 : 300_000,
    // At midnight the last answer stays on screen until the new one arrives, but never that of another account.
    placeholderData: (last, query) => query?.queryKey[1] === user ? last : undefined,
    ...oneRetry,
    // Optional, so nobody is told about a failure. Coming back to the app tries again.
    refetchOnWindowFocus: true,
  });
  const take = useCallback<AskMilestones>(async (show, known, signal) => {
    const { fresh } = await withTimeLimit(signal, limited =>
      read(supabase.rpc('take_milestones', { p_show: show, p_device: device }).abortSignal(limited), user)) as { fresh: string[] };
    client.setQueriesData<Streaks | null>({ queryKey: ['streaks', user] }, summary => summary &&
      { ...summary, started: true, waiting: summary.waiting.filter(code => !show.includes(code)),
        milestones: [...new Set([...summary.milestones, ...streakGoalsOf(summary.best), ...known, ...fresh])] });
    return fresh;
  }, [client, user]);
  return { data, isPending, take };
}

/** As soon as a save that can count as study is over. Drops requests from before it, also a first one that others would join. */
export function cancelStreaks(client: QueryClient, user: string) {
  void client.cancelQueries({ queryKey: ['streaks', user] });
}

/** Then the summary is asked for again, every time: only the server knows which date a save counted for. */
export function refreshStreaks(client: QueryClient, user: string) {
  void client.invalidateQueries({ queryKey: ['streaks', user], predicate: ({ state }) => state.data !== null });
}
