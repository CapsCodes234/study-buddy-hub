import { supabase } from '@/integrations/supabase/client';
import { noteSave } from '@/features/achievements/saves';
import { checked } from './syllabus';
import { dayDistance, isDateKey, StudyError, type CalendarEvent, type Reflection } from './model';
import { inZone } from './useToday';

export const eventTypes = { task: 'Task', assignment: 'Assignment', exam: 'Exam', mock: 'Mock exam', study: 'Study session', other: 'Reminder' } as const;
export type EventKind = keyof typeof eventTypes;
export type PlanInput = {
  subject: string; kind: EventKind; title: string; date: string; notes: string;
  time?: string; duration?: number; outcome?: string;
  priority?: number; remind?: boolean; lead?: number;
};

export function eventDate(row: CalendarEvent) {
  if (row.is_all_day) return row.start_at.slice(0, 10);
  const date = new Date(row.start_at);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

export function localTime(row: CalendarEvent) {
  return row.is_all_day ? '' : new Date(row.start_at).toTimeString().slice(0, 5);
}

export function eventKind(row: CalendarEvent): EventKind {
  if (row.source_entity_type === 'task' || row.source_entity_type === 'assignment') return row.source_entity_type;
  if (row.event_type === 'exam') return row.source_entity_type === 'mock' ? 'mock' : 'exam';
  return row.event_type === 'study' ? 'study' : 'other';
}

export const priorityLabels = ['Low', 'Normal', 'High'];
export const views = {
  agenda: 'Upcoming', today: 'Today', week: 'Next 7 days', overdue: 'Overdue', done: 'Completed', history: 'Past dates',
};
export type PlannerView = keyof typeof views;

export function canComplete(row: CalendarEvent) {
  return row.source_entity_type !== 'paper_plan' && ['task', 'assignment', 'study'].includes(eventKind(row));
}

export function inView(row: CalendarEvent, today: string, view: PlannerView) {
  if (view === 'done') return !!row.completed_at;
  if (row.completed_at) return false;
  const diff = dayDistance(eventDate(row), today);
  if (view === 'overdue') return diff < 0 && canComplete(row);
  if (view === 'history') return diff < 0;
  if (view === 'today') return diff === 0;
  if (view === 'week') return diff >= 0 && diff < 7;
  return diff >= 0;
}

export function completeEvent(row: CalendarEvent, done: boolean) {
  if (!canComplete(row)) throw new StudyError('Open the original activity to update it.');
  const saved = checked(inZone(supabase.rpc('set_planner_completion', { p_id: row.id, p_version: row.version, p_done: done })));
  return done ? noteSave(saved, event => event?.completed_at) : saved;
}

export function eventTimes(input: PlanInput) {
  if (!isDateKey(input.date)) throw new StudyError('Choose a valid date.');
  if (!input.time) return {
    start_at: input.date + 'T12:00:00Z', end_at: null, is_all_day: true, timezone: 'UTC',
  };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) throw new StudyError('Choose a valid local time.');
  const start = new Date(input.date + 'T' + input.time);
  if (start.toTimeString().slice(0, 5) !== input.time || start.getDate() !== Number(input.date.slice(-2))) throw new StudyError('This time doesn’t exist on that date. Choose a different time.');
  if (input.duration !== undefined && (!Number.isInteger(input.duration) || input.duration < 1 || input.duration > 1440)) {
    throw new StudyError('Enter a duration from 1 to 1,440 minutes.');
  }
  return { start_at: start.toISOString(), is_all_day: false,
    end_at: input.duration ? new Date(start.getTime() + input.duration * 60000).toISOString() : null,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
}

export async function saveEvent(user: string, input: PlanInput, operationId: string, current?: CalendarEvent) {
  const title = input.title.trim();
  if (!title || title.length > 180 || input.notes.length > 4000) throw new StudyError('Check the title and notes.');
  if (input.kind === 'study' && (!input.time || !input.duration)) throw new StudyError('Choose a time and duration for the study session.');
  const times = eventTimes(input);
  const priority = input.priority ?? 1;
  const lead = input.lead ?? null;
  if (![0,1,2].includes(priority) || (lead !== null && (!Number.isInteger(lead) || lead < 0 || lead > 10080)))
    throw new StudyError('Check the priority and reminder time.');
  const outcome = input.subject ? input.outcome || null : null;
  if (current) return checked(supabase.rpc('save_planner_event', {
    p_id: current.id, p_version: current.version, p_title: title, p_notes: input.notes,
    p_start: times.start_at, p_end: times.end_at, p_all_day: times.is_all_day, p_timezone: times.timezone,
    p_priority: priority, p_reminder: input.remind ?? true, p_minutes: lead, p_subject: input.subject || null,
    p_outcome: outcome,
  }));
  return checked(supabase.from('calendar_events').insert({
    priority, reminder_enabled: input.remind ?? true, reminder_minutes: lead, custom_syllabus_node_id: outcome,
    user_id: user, user_subject_id: input.subject || null, title, description: input.notes,
    event_type: input.kind === 'mock' ? 'exam' : input.kind === 'task' ? 'other' : input.kind === 'assignment' ? 'deadline' : input.kind,
    source_entity_type: input.kind,
    client_operation_id: operationId, ...times,
  }));
}

export function removeEvent(row: CalendarEvent) {
  return checked(supabase.rpc('soft_delete_calendar_event', { p_event_id: row.id, p_base_version: row.version }));
}

export type ReflectionInput = Pick<Reflection, 'wins' | 'challenges' | 'next_steps' | 'rating'>;
export async function saveReflection(user: string, week: string, input: ReflectionInput, operationId: string, existing?: Reflection) {
  if (![input.wins, input.challenges, input.next_steps].some(text => text?.trim()) && !input.rating) {
    throw new StudyError('Add a rating or write a reflection before saving.');
  }
  if (existing) return checked(supabase.rpc('update_weekly_reflection_if_version', {
    p_reflection_id: existing.id, p_base_version: existing.version, p_wins: input.wins,
    p_challenges: input.challenges, p_next_steps: input.next_steps, p_rating: input.rating,
  }));
  return checked(supabase.from('weekly_reflections').insert({
    user_id: user, week_start: week, ...input, client_operation_id: operationId,
  }));
}

export function removeReflection(row: Reflection) {
  return checked(supabase.rpc('soft_delete_weekly_reflection', { p_reflection_id: row.id, p_base_version: row.version }));
}
