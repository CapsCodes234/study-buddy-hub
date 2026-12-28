import { supabase } from '@/integrations/supabase/client';
import { noteSave } from '@/features/achievements/saves';
import type { ConfidenceState } from '@/types';
import type { SyllabusRow } from '@/lib/csvImport';
import {
  confidenceValues, isDateKey, prepareTopics, stageOf, StudyError, withStage,
  type Deadline, type Node, type Topic,
} from './model';
import { inZone } from './useToday';

export async function checked<T>(request: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

export async function addTopics(user: string, subject: string, nodes: Node[], entries: SyllabusRow[], source: 'manual' | 'csv' | 'legacy') {
  if (entries.length > 1000) throw new StudyError('Split the import into batches of up to 1,000 outcomes.');
  const prepared = prepareTopics(user, subject, nodes, entries, source);
  if (!prepared.outcomes.length) throw new StudyError('These outcomes are already in this subject.');
  await checked(supabase.from('custom_syllabus_nodes').insert(prepared.rows));
  return prepared;
}

export function updateOutcome(topic: Topic, title: string, level?: string) {
  const { node } = topic;
  if (!title.trim() || title.length > 2000) throw new StudyError('Enter an outcome of up to 2,000 characters.');
  return checked(supabase.rpc('update_custom_syllabus_node_if_version', {
    p_node_id: node.id, p_base_version: node.version, p_title: title.trim(),
    p_parent_id: node.parent_id, p_node_code: node.node_code, p_description:
      level === undefined || level === (stageOf(node) ?? '') ? node.description : withStage(node.description, level),
    p_node_type: node.node_type, p_sort_order: node.sort_order,
  }));
}

export function removeOutcome(topic: Topic) {
  return checked(supabase.rpc('soft_delete_custom_syllabus_node', {
    p_node_id: topic.id, p_base_version: topic.node.version,
  }));
}

export function rateTopic(topic: Topic, confidence: ConfidenceState) {
  const saved = checked(inZone(supabase.rpc('set_syllabus_progress', {
    p_user_subject_id: topic.node.user_subject_id, p_custom_syllabus_node_id: topic.id,
    p_syllabus_node_id: null, p_confidence_status: confidenceValues[confidence],
    p_base_version: topic.progress?.version ?? 0, p_client_operation_id: crypto.randomUUID(),
  })));
  // Taking a rating back isn't study.
  return confidence === 'not_started' ? saved : noteSave(saved, row => row?.last_reviewed_at);
}

export function saveNote(topic: Topic, content: string) {
  if (content.length > 20000) throw new StudyError('Keep the note under 20,001 characters.');
  if (!content.trim()) {
    if (!topic.note) return Promise.resolve();
    return checked(supabase.rpc('soft_delete_syllabus_note', {
      p_note_id: topic.note.id, p_base_version: topic.note.version,
    }));
  }
  return checked(supabase.rpc('set_syllabus_note', {
    p_user_subject_id: topic.node.user_subject_id, p_custom_syllabus_node_id: topic.id,
    p_syllabus_node_id: null, p_content: content, p_base_version: topic.note?.version ?? 0,
    p_client_operation_id: crypto.randomUUID(),
  }));
}

export function setDeadline(topic: Topic, date: string, current?: Deadline, reminder = true, done = false) {
  if (!date && current) return checked(supabase.rpc('soft_delete_chapter_deadline', {
    p_deadline_id: current.id, p_base_version: current.version,
  }));
  if (!isDateKey(date)) throw new StudyError('Choose a valid date.');
  const due = date + 'T12:00:00Z';
  if (current) return checked(supabase.rpc('update_chapter_deadline_if_version', {
    p_deadline_id: current.id, p_base_version: current.version, p_title_override: topic.mainTopic,
    p_due_at: due, p_status: done ? 'completed' : 'planned', p_reminder_enabled: reminder,
  }));
  return checked(supabase.from('chapter_deadlines').insert({
    user_id: topic.node.user_id, user_subject_id: topic.node.user_subject_id, custom_syllabus_node_id: topic.chapterId,
    title_override: topic.mainTopic, due_at: due, reminder_enabled: reminder, client_operation_id: crypto.randomUUID(),
  }));
}
