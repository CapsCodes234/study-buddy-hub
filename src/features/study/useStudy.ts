import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { cancelStreaks, refreshStreaks } from '@/features/streaks/useStreaks';
import { oneRetry, read, type Query } from '@/lib/recovery';
import { StudyError, studyError, type ActiveSubject, type StudyData } from './model';

const pageSize = 500;

async function readPages<T>(user: string, page: (from: number, to: number) => Query<T[]>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const data = await read(page(rows.length, rows.length + pageSize - 1), user);
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

// Queries are deliberately explicit so changes to database types break the
// build instead of silently entering an untyped table-name dispatcher.
function queries(user: string, signal: AbortSignal) {
  return {
    nodes: () => readPages(user, (start, end) => supabase.from('custom_syllabus_nodes').select('*')
      .eq('user_id', user).is('deleted_at', null).order('id').range(start, end).abortSignal(signal)),
    notes: () => readPages(user, (start, end) => supabase.from('syllabus_notes').select('*')
      .eq('user_id', user).is('deleted_at', null).order('id').range(start, end).abortSignal(signal)),
    progress: () => readPages(user, (start, end) => supabase.from('user_syllabus_progress').select('*')
      .eq('user_id', user).is('deleted_at', null).order('id').range(start, end).abortSignal(signal)),
    attempts: () => readPages(user, (start, end) => supabase.from('paper_attempts').select('*')
      .eq('user_id', user).is('deleted_at', null).order('attempt_date', { ascending: false })
      .order('created_at', { ascending: false }).order('id').range(start, end).abortSignal(signal)),
    components: () => readPages(user, (start, end) => supabase.from('custom_components').select('*')
      .eq('user_id', user).is('deleted_at', null).order('display_order').order('id').range(start, end).abortSignal(signal)),
    deadlines: () => readPages(user, (start, end) => supabase.from('chapter_deadlines').select('*')
      .eq('user_id', user).is('deleted_at', null).in('status', ['planned', 'completed']).order('due_at').order('id')
      .range(start, end).abortSignal(signal)),
    events: () => readPages(user, (start, end) => supabase.from('calendar_events').select('*')
      .eq('user_id', user).is('deleted_at', null).order('start_at').order('id').range(start, end).abortSignal(signal)),
    reflections: () => readPages(user, (start, end) => supabase.from('weekly_reflections').select('*')
      .eq('user_id', user).is('deleted_at', null).order('week_start', { ascending: false })
      .order('id').range(start, end).abortSignal(signal)),
  } satisfies { [K in keyof StudyData]: () => Promise<StudyData[K]> };
}

function useTable<K extends keyof StudyData>(user: string, table: K) {
  return useQuery<StudyData[K]>({
    queryKey: ['study', user, table],
    queryFn: ({ signal }) => queries(user, signal)[table]() as Promise<StudyData[K]>,
    enabled: Boolean(user),
    staleTime: 30_000,
    ...oneRetry,
  });
}

export function useStudy(user: string, subjects: ActiveSubject[]) {
  const client = useQueryClient();
  const nodes = useTable(user, 'nodes');
  const notes = useTable(user, 'notes');
  const progress = useTable(user, 'progress');
  const attempts = useTable(user, 'attempts');
  const components = useTable(user, 'components');
  const deadlines = useTable(user, 'deadlines');
  const events = useTable(user, 'events');
  const reflections = useTable(user, 'reflections');
  const results = [nodes, notes, progress, attempts, components, deadlines, events, reflections];

  const data = useMemo<StudyData>(() => {
    const activeIds = new Set(subjects.map(subject => subject.userSubjectId));
    const active = (row: { user_id: string; user_subject_id: string | null }) =>
      row.user_id === user && activeIds.has(row.user_subject_id);
    return {
      nodes: nodes.data?.filter(active) ?? [], notes: notes.data?.filter(active) ?? [],
      progress: progress.data?.filter(active) ?? [], attempts: attempts.data?.filter(active) ?? [],
      components: components.data?.filter(active) ?? [], deadlines: deadlines.data?.filter(active) ?? [],
      events: events.data?.filter(row => active(row) || (row.user_id === user && !row.user_subject_id)) ?? [],
      reflections: reflections.data?.filter(row => row.user_id === user) ?? [],
    };
  }, [user, subjects, nodes.data, notes.data, progress.data, attempts.data, components.data,
    deadlines.data, events.data, reflections.data]);

  return {
    data, pending: results.some(result => result.isPending),
    retrying: results.some(result => result.isPending && result.failureCount > 0),
    errors: results.flatMap(result => result.error ?? []),
    missing: results.some(result => !result.data),
    refresh: () => client.invalidateQueries({ queryKey: ['study', user] }),
  };
}

/** Where work that counts as study is saved. */
const studied: (keyof StudyData)[] = ['progress', 'attempts', 'events'];

export function useSave(user: string) {
  const client = useQueryClient();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  async function save(tables: (keyof StudyData)[], operation: () => Promise<unknown>) {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    setError('');
    const refresh = async () => {
      const counts = tables.some(table => studied.includes(table));
      // At once: a summary that was requested before the save must not arrive after it.
      if (counts) cancelStreaks(client, user);
      await Promise.all(tables.map(table => client.invalidateQueries({ queryKey: ['study', user, table] })));
      if (counts) refreshStreaks(client, user);
    };
    try {
      if (!navigator.onLine) throw new StudyError('You’re offline. Reconnect before saving.');
      const { data, error } = await supabase.auth.getSession();
      if (error || data.session?.user.id !== user) throw new StudyError('Your session changed. Sign in again.');
      await operation();
      await refresh();
      return true;
    } catch (reason) {
      setError(studyError(reason));
      // A response can be lost after a commit. Reconcile with the server and
      // leave the user's input open rather than replaying an ambiguous write.
      if (navigator.onLine && !(reason instanceof StudyError)) await refresh();
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { save, busy, error, clearError: () => setError('') };
}
