import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { checked } from './syllabus';
import { dateKey, isDateKey, marksPercentage, StudyError, type Attempt, type CalendarEvent, type Component } from './model';
import { inZone } from './useToday';

export const sessions = {
  feb_mar: 'Feb/Mar', may_jun: 'May/June', oct_nov: 'Oct/Nov', other: 'Specimen / other',
};

export const paperSchema = z.object({
  name: z.string().trim().min(1).max(160),
  componentId: z.string().uuid().nullable(),
  year: z.number().int().min(1900),
  session: z.enum(['feb_mar', 'may_jun', 'oct_nov', 'other']),
  variant: z.string().max(16),
  date: z.string().refine(isDateKey),
  maximum: z.number().positive().max(999999.99),
  score: z.number().min(0).nullable(),
  duration: z.number().int().min(1).max(1440).nullable(),
  notes: z.string().max(20000),
});

export type PaperInput = z.infer<typeof paperSchema>;

export function validatePaper(input: PaperInput, today = dateKey()) {
  const result = paperSchema.safeParse(input);
  if (!result.success) throw new StudyError('Check the paper name, marks, year, date and duration.');
  if (input.year > Number(today.slice(0, 4))) throw new StudyError('The paper year can’t be in the future.');
  if (input.score !== null && input.date > today) throw new StudyError('A marked attempt must be dated today or earlier.');
  marksPercentage(input.score ?? 0, input.maximum);
  return result.data;
}

// Plans are dated study events. An unmarked paper is never stored as a zero.
export function readPlan(event: CalendarEvent): PaperInput | null {
  if (event.source_entity_type !== 'paper_plan' || !event.description) return null;
  try {
    const parsed = paperSchema.safeParse(JSON.parse(event.description));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function attemptInput(row: Attempt): PaperInput {
  return {
    name: row.component_name_snapshot || row.paper_code_snapshot || 'Paper',
    componentId: row.custom_component_id, year: row.paper_year ?? Number(row.attempt_date.slice(0, 4)),
    session: row.session === 'feb_mar' || row.session === 'may_jun' || row.session === 'oct_nov' ? row.session : 'other',
    variant: row.variant ?? '', date: row.attempt_date, maximum: row.max_marks, score: row.score,
    duration: row.duration_minutes, notes: row.notes ?? '',
  };
}

export function savePaper(user: string, subject: string, input: PaperInput, operation: string,
  current?: Attempt, plan?: CalendarEvent): Promise<{ created_at: string } | null> {
  const value = validatePaper(input);
  if (value.score === null) {
    if (current) throw new StudyError('A saved attempt must have a mark.');
    const details = {
      title: value.name, description: JSON.stringify(value), start_at: value.date + 'T12:00:00Z',
      end_at: null, timezone: 'UTC', is_all_day: true,
    };
    if (plan) return checked(supabase.rpc('update_calendar_event_if_version', {
      p_event_id: plan.id, p_base_version: plan.version, p_title: details.title, p_description: details.description,
      p_start_at: details.start_at, p_end_at: null, p_timezone: details.timezone, p_is_all_day: true,
    }));
    return checked(supabase.from('calendar_events').insert({
      user_id: user, user_subject_id: subject, event_type: 'study', source_entity_type: 'paper_plan',
      client_operation_id: operation, ...details,
    }));
  }
  if (current) return checked(supabase.rpc('update_paper_attempt_if_version', {
    p_attempt_id: current.id, p_base_version: current.version, p_attempt_date: value.date,
    p_score: value.score, p_max_marks: value.maximum, p_duration_minutes: value.duration,
    p_notes: value.notes,
  }));
  return checked(inZone(supabase.from('paper_attempts').insert({
    user_id: user, user_subject_id: subject, client_operation_id: plan?.id ?? operation,
    custom_component_id: value.componentId, component_name_snapshot: value.name,
    paper_year: value.year, session: value.session, variant: value.variant || null,
    attempt_date: value.date, score: value.score, max_marks: value.maximum,
    duration_minutes: value.duration, notes: value.notes,
  }).select('created_at').single()));
}

export function removeAttempt(row: Attempt) {
  return checked(supabase.rpc('soft_delete_paper_attempt', { p_attempt_id: row.id, p_base_version: row.version }));
}

export type ComponentInput = Pick<Component, 'name' | 'paper_code' | 'total_marks' | 'duration_minutes' | 'weighting_percent'>;

export function saveComponent(user: string, subject: string, details: ComponentInput, operationId: string, current?: Component) {
  if (!details.name.trim() || details.name.length > 160) throw new StudyError('Enter a component name.');
  if (details.total_marks !== null) marksPercentage(0, details.total_marks);
  if (current) return checked(supabase.rpc('update_custom_component_if_version', {
    p_component_id: current.id, p_base_version: current.version,
    p_name: details.name, p_paper_code: details.paper_code, p_total_marks: details.total_marks,
    p_duration_minutes: details.duration_minutes, p_weighting_percent: details.weighting_percent,
    p_display_order: current.display_order,
  }));
  return checked(supabase.from('custom_components').insert({
    ...details, user_id: user, user_subject_id: subject, client_operation_id: operationId,
  }));
}

export function removeComponent(row: Component) {
  return checked(supabase.rpc('soft_delete_custom_component', { p_component_id: row.id, p_base_version: row.version }));
}
