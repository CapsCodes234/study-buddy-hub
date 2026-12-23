import type { Database } from '@/integrations/supabase/types';
import type { Bullet, Subject } from '@/types';
import type { SyllabusRow } from '@/lib/csvImport';
import type { ConfidenceState } from '@/types/reminders';

type Tables = Database['public']['Tables'];
export type Row<T extends keyof Tables> = Tables[T]['Row'];
export type Insert<T extends keyof Tables> = Tables[T]['Insert'];
export type Node = Row<'custom_syllabus_nodes'>;
export type Attempt = Row<'paper_attempts'>;
export type CalendarEvent = Row<'calendar_events'>;
export type Reflection = Row<'weekly_reflections'>;
export type Deadline = Row<'chapter_deadlines'>;
export type Component = Row<'custom_components'>;
export type Progress = Row<'user_syllabus_progress'>;
export type Note = Row<'syllabus_notes'>;
export type ActiveSubject = Subject & { userSubjectId: string };
export type Topic = Bullet & {
  node: Node;
  chapterId: string;
  progress?: Progress;
  note?: Note;
};
export interface StudyData {
  nodes: Node[];
  progress: Progress[];
  notes: Note[];
  attempts: Attempt[];
  components: Component[];
  deadlines: Deadline[];
  events: CalendarEvent[];
  reflections: Reflection[];
}

export interface Workspace {
  user: string;
  subjects: ActiveSubject[];
  topics: Topic[];
  data: StudyData;
}
export type SubjectWorkspace = Workspace & { subject: ActiveSubject };

export const emptyStudy: StudyData = {
  nodes: [], progress: [], notes: [], attempts: [], components: [],
  deadlines: [], events: [], reflections: [],
};

export const confidenceValues: Record<ConfidenceState, string | null> = {
  confident: 'green', in_progress: 'amber', needs_revision: 'red', not_started: null,
};

function byTarget<T extends {custom_syllabus_node_id: string | null}>(rows: T[]) {
  return new Map(rows.map(row => [row.custom_syllabus_node_id, row]));
}

// Keep subject identity independent of its editable display name. Exclude
// archived subjects and never treat orphaned notes as a different user's data.
export function topicsFor(data: StudyData, subjects: ActiveSubject[]): Topic[] {
  const bySubject = new Map(subjects.map(subject => [subject.userSubjectId, subject.id]));
  const byId = new Map(data.nodes.map(node => [node.id, node]));
  const progressById = byTarget(data.progress);
  const noteById = byTarget(data.notes);
  const topics: Topic[] = [];
  for (const node of data.nodes) {
    const subjectId = bySubject.get(node.user_subject_id);
    if (!subjectId || node.node_type !== 'learning_outcome' || node.deleted_at) continue;
    const parent = byId.get(node.parent_id);
    const sub = parent?.node_type === 'subtopic' ? parent : null;
    const chapter = sub ? byId.get(sub.parent_id) : parent;
    const progress = progressById.get(node.id);
    const note = noteById.get(node.id);
    const color = progress?.confidence_status;
    topics.push({
      node, chapterId: chapter?.id ?? node.id, progress, note,
      id: node.id, subjectId, mainTopic: chapter?.title ?? 'Other topics',
      subtopic: sub?.title || '', bulletText: node.title, outcomeNumber: node.node_code ?? undefined,
      status: color === 'green' ? 'Green' : color === 'amber' ? 'Amber' : color === 'red' ? 'Red' : null,
      done: color === 'green' || color === 'red', comment: note?.content ?? '',
      createdAt: node.created_at,
      updatedAt: [node.updated_at, progress?.updated_at, note?.updated_at].filter(Boolean).sort().pop()!,
    });
  }
  return topics.sort((a, b) => a.node.sort_order - b.node.sort_order || a.createdAt.localeCompare(b.createdAt));
}

export const normalize = (s: string) => s.trim().normalize('NFC').replace(/\s+/g, ' ').toLowerCase();

export function stageOf(node: Node) {
  return node.description?.startsWith('Stage: ') ? node.description.slice(7).split('\n')[0] : undefined;
}

export function withStage(description: string | null, level: string) {
  if (level.length > 100 || /[\r\n]/.test(level)) throw new StudyError('Use a stage name of up to 100 characters on one line.');
  const extra = description?.replace(/^Stage: [^\n]*(?:\n|$)/, '') ?? '';
  return [level.trim() ? 'Stage: ' + level.trim() : '', extra].filter(Boolean).join('\n') || null;
}

export function topicKey(row: SyllabusRow) {
  return JSON.stringify([row.mainTopic, row.subtopic, row.bulletText].map(normalize));
}

// Prepare one multi-row insert, with parents before children. A failed insert
// rolls back all rows. Reuse existing chapters on subsequent CSV imports.
export function prepareTopics(
  userId: string, subjectId: string, existing: Node[], inputs: SyllabusRow[],
  source: 'manual' | 'csv' | 'legacy', newId: (identity: string) => string = () => crypto.randomUUID(),
  reviewed = false,
) {
  const lookup = new Map<string, string>();
  const rows: Insert<'custom_syllabus_nodes'>[] = [];
  const outcomes: string[] = [];
  let order = 0;
  const duplicates: number[] = [];
  // A reviewed sheet may distinguish x from X, different codes or different stages.
  // Manual and legacy callers retain their original space/case-insensitive matching.
  const key = (type: string, parent: string | null, title: string, code?: string | null, level?: string) =>
    JSON.stringify([type, parent, reviewed ? title.trim().normalize('NFC') : normalize(title),
      reviewed ? code?.trim() || '' : '', reviewed || source === 'manual' ? level || '' : '']);
  for (const node of existing) {
    if (node.user_id !== userId || node.user_subject_id !== subjectId || node.deleted_at) continue;
    lookup.set(key(node.node_type, node.parent_id, node.title, node.node_code, stageOf(node)), node.id);
    order = Math.max(order, node.sort_order + 1);
  }
  function add(type: string, parent: string | null, title: string, code?: string, level?: string) {
    const identity = key(type, parent, title, code, level?.trim());
    const found = lookup.get(identity);
    if (found) return found;
    const id = newId(identity);
    lookup.set(identity, id);
    rows.push({
      id, user_id: userId, user_subject_id: subjectId, parent_id: parent, node_type: type,
      title: title.trim(), node_code: code?.trim() || null, sort_order: order++,
      client_operation_id: id, source_type: source,
      description: (reviewed || source === 'manual') && level ? withStage(null, level) : null,
    });
    if (type === 'learning_outcome') outcomes.push(id);
    return id;
  }
  for (const [index,input] of inputs.entries()) {
    if (!input.mainTopic.trim() || !input.bulletText.trim() ||
        input.mainTopic.length > 250 || input.subtopic.length > 250 || input.bulletText.length > 2000) {
      throw new StudyError('Enter a chapter and outcome. Limit chapter and subtopic names to 250 characters and outcomes to 2,000.');
    }
    const chapter = add('topic', null, input.mainTopic, input.topicNumber);
    const parent = input.subtopic.trim() ? add('subtopic', chapter, input.subtopic) : chapter;
    const before = outcomes.length;
    add('learning_outcome', parent, input.bulletText, input.outcomeNumber, input.level);
    if (before === outcomes.length) duplicates.push(index);
  }
  return { rows, outcomes, skipped: inputs.length - outcomes.length, duplicates };
}

export class StudyError extends Error {}

export function studyError(error: unknown): string {
  if (error instanceof StudyError) return error.message;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 'You’re offline. Reconnect and try again.';
  const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
  switch (code) {
    case '40001': return 'This record changed elsewhere. Reopen it to review the latest version before saving.';
    case '23505': return 'This record already exists. Refresh and check your saved work before trying again.';
    case '23503':
    case '23514': return 'Check the subject and the values you entered, then try again.';
    case '42501':
    case 'PGRST301': return 'Your session may have expired. Sign in again to continue.';
    default: return 'We couldn’t confirm this change. Check your connection and refresh before retrying.';
  }
}

export function dateKey(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

export function isDateKey(value: string) {
  return /^\d{4}-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}

// All-day items use the date part of a UTC instant on every device. Local
// midnight arithmetic would lose or add an hour over a DST transition.
export function dayDistance(date: string, today = dateKey()) {
  return (Date.parse(date.slice(0, 10)) - Date.parse(today)) / 86_400_000;
}

export function displayDate(key: string) {
  return new Date(key.slice(0, 10) + 'T12:00:00Z').toLocaleDateString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });
}

export function weekStart(date = new Date()) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() - (copy.getDay() + 6) % 7);
  return dateKey(copy);
}

export function marksPercentage(score: number, maximum: number) {
  if (!Number.isFinite(score) || !Number.isFinite(maximum) || score < 0 ||
      maximum <= 0 || score > maximum || maximum > 999999.99 ||
      [score, maximum].some(n => Math.abs(Math.round(n * 100) - n * 100) > 1e-7)) {
    throw new StudyError('Enter valid marks with up to two decimal places. The score must be between zero and the maximum.');
  }
  return Math.round(score / maximum * 10000) / 100;
}

export function meanScore(attempts: Pick<Attempt, 'score' | 'max_marks'>[]) {
  if (!attempts.length) return null;
  return Math.round(attempts.reduce((sum, row) => sum + row.score / row.max_marks, 0) * 1000 / attempts.length) / 10;
}

export function summarize(topics: Topic[], attempts: Attempt[]) {
  const confident = topics.filter(t => t.status === 'Green').length;
  const review = topics.filter(t => t.status === 'Red');
  const rated = topics.filter(t => t.status !== null).length;
  return { confident, rated, review, total: topics.length, average: meanScore(attempts),
    percent: topics.length ? Math.round(confident * 100 / topics.length) : 0 };
}

export function studyPriorities(topics: Topic[], deadlines: Deadline[]) {
  const due = new Map(deadlines.filter(d => !d.status || d.status === 'planned').map(d => [d.custom_syllabus_node_id, d.due_at]));
  const rank = (topic: Topic) => topic.status === 'Red' ? 0 : topic.status === 'Amber' ? 1 : 2;
  return topics.filter(t => t.status !== 'Green').sort((a, b) =>
    rank(a) - rank(b) || (due.get(a.chapterId) ?? '9999').localeCompare(due.get(b.chapterId) ?? '9999') ||
    a.updatedAt.localeCompare(b.updatedAt)
  ).slice(0, 3);
}
