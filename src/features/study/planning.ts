import { supabase } from '@/integrations/supabase/client';
import { checked } from './syllabus';
import { isDateKey, StudyError, type CalendarEvent, type Reflection } from './model';

export const eventTypes = { exam: 'Exam', mock: 'Mock exam', study: 'Study session', other: 'Reminder' } as const;
export type EventKind = keyof typeof eventTypes;
export type PlanInput = {
  subject: string; kind: EventKind; title: string; date: string; notes: string;
  time?: string; duration?: number;
};

export function eventDate(row: CalendarEvent) {
  if (row.is_all_day) return row.start_at.slice(0, 10);
  const date = new Date(row.start_at);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

export function eventKind(row: CalendarEvent): EventKind {
  if (row.event_type === 'exam') return row.source_entity_type === 'mock' ? 'mock' : 'exam';
  return row.event_type === 'study' ? 'study' : 'other';
}

export function eventTimes(input: PlanInput) {
  if (!isDateKey(input.date)) throw new StudyError('Choose a valid date.');
  if (!input.time) return {
    start_at: input.date + 'T12:00:00Z', end_at: null, is_all_day: true, timezone: 'UTC',
  };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) throw new StudyError('Choose a valid local time.');
  const start = new Date(input.date + 'T' + input.time);
  if (start.getHours() !== Number(input.time.slice(0, 2))) throw new StudyError('This time doesn’t exist on that date. Choose a different time.');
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
  if (current) return checked(supabase.rpc('update_calendar_event_if_version', {
    p_event_id: current.id, p_base_version: current.version, p_title: title, p_description: input.notes,
    p_start_at: times.start_at, p_end_at: times.end_at, p_is_all_day: times.is_all_day, p_timezone: times.timezone,
  }));
  return checked(supabase.from('calendar_events').insert({
    user_id: user, user_subject_id: input.subject || null, title, description: input.notes,
    event_type: input.kind === 'mock' ? 'exam' : input.kind, source_entity_type: input.kind,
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
