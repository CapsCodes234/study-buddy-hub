import { useCallback } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useToday } from '@/features/study/useToday';
import { oneRetry, read, ReadError, withTimeLimit } from '@/lib/recovery';
import { studiedToday, type Streaks } from './streaks';

/**
 * Null means that this server doesn't count study days, before the database change or after it was undone.
 * Everything else about the app works without them.
 */
async function load(user: string, signal: AbortSignal): Promise<Streaks | null> {
  const p_zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    return await withTimeLimit(signal, limited => read(supabase.rpc('study_summary', { p_zone }).abortSignal(limited), user)) as Streaks;
  } catch (error) {
    if (error instanceof ReadError && error.code === 'PGRST202') return null;
    throw error;
  }
}

/** One query for the header, the dashboard and the celebrations. A new day on the device asks again. */
export function useStreaks(user: string, enabled = true) {
  const client = useQueryClient();
  const today = useToday();
  const { data, isPending } = useQuery({
    queryKey: ['streaks', user, today],
    queryFn: ({ signal }) => load(user, signal),
    enabled: enabled && !!user,
    staleTime: 300_000,
    // At midnight the last answer stays on screen until the new one arrives, but never that of another account.
    placeholderData: (last, query) => query?.queryKey[1] === user ? last : undefined,
    ...oneRetry,
    // Optional, so nobody is told about a failure. Coming back to the app tries again.
    refetchOnWindowFocus: true,
  });
  /** Has the server record what the saved records show. Returns the codes that are new, on one device only. */
  const take = useCallback(async (codes: string[]) => {
    const { fresh } = await withTimeLimit(new AbortController().signal, limited =>
      read(supabase.rpc('take_milestones').abortSignal(limited), user)) as { fresh: string[] };
    client.setQueriesData<Streaks | null>({ queryKey: ['streaks', user] }, known => known &&
      { ...known, started: true, waiting: false, milestones: [...new Set([...known.milestones, ...codes, ...fresh])] });
    return fresh;
  }, [client, user]);
  return { data, isPending, take };
}

/** After a save that can count as study. Once today is counted, more work on the same day changes nothing. */
export function refreshStreaks(client: QueryClient, user: string) {
  void client.invalidateQueries({ queryKey: ['streaks', user], predicate: ({ state }) => {
    const known = state.data as Streaks | null | undefined;
    return known !== null && !(known && studiedToday(known));
  } });
}
