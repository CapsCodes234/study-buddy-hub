import { useQuery, type QueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { ownSaves } from '@/features/achievements/saves';
import { dateKey } from '@/features/study/model';
import { inZone, useTimeZone, useToday } from '@/features/study/useToday';
import { isRetryableRead, oneRetry, read, ReadError, withTimeLimit } from '@/lib/recovery';
import type { Streaks } from './streaks';

export type StreakAnswer = {
  /**
   * Null means that this server doesn't count study days, before the database change or after it was undone.
   * Everything else about the app works without them.
   */
  streaks: Streaks | null;
  /** Saves of this visit that were finished when the question was sent. The answer covers them. */
  saves: string[];
};

async function load(user: string, zone: string, signal: AbortSignal): Promise<StreakAnswer> {
  const saves = ownSaves();
  try {
    const streaks = await withTimeLimit(signal, limited =>
      read(inZone(supabase.rpc('study_summary'), zone).abortSignal(limited), user));
    return { streaks: streaks as unknown as Streaks, saves };
  } catch (error) {
    if (error instanceof ReadError && error.code === 'PGRST202') return { streaks: null, saves };
    throw error;
  }
}

/** One query for the header, the dashboard and the celebrations. A new day or time zone on the device asks again. */
export function useStreaks(user: string, enabled = true) {
  const today = useToday();
  const zone = useTimeZone();
  const { data, isPending, errorUpdateCount } = useQuery({
    queryKey: ['streaks', user, today, zone],
    queryFn: ({ signal }) => load(user, zone, signal),
    enabled: enabled && !!user,
    // While the device and the server don't agree on the date, one of them is about to change it.
    staleTime: ({ state }) => state.data?.streaks && state.data.streaks.today !== dateKey() ? 0 : 300_000,
    // At midnight the last answer stays on screen until the new one arrives, but never that of another account.
    placeholderData: (last, query) => query?.queryKey[1] === user ? last : undefined,
    ...oneRetry,
    // Optional, so nobody is told about a failure. It is made up for once a minute, or when the student comes back to the app.
    refetchInterval: ({ state }) => isRetryableRead(state.error) && 60_000,
    refetchOnWindowFocus: true,
  });
  return { answer: data, streaks: data?.streaks, pending: isPending && !errorUpdateCount };
}

/** As soon as a save that can count as study is over. Drops requests from before it, also a first one that others would join. */
export function cancelStreaks(client: QueryClient, user: string) {
  void client.cancelQueries({ queryKey: ['streaks', user] });
}

/** Then the summary is asked for again, every time: only the server knows which date a save counted for. */
export function refreshStreaks(client: QueryClient, user: string) {
  void client.invalidateQueries({ queryKey: ['streaks', user] });
}
