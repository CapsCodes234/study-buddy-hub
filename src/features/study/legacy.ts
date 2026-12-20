import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { checked } from './syllabus';
import { savePaper, validatePaper, type PaperInput } from './papers';
import { normalize, prepareTopics, StudyError, topicKey, type ActiveSubject, type Workspace } from './model';

const id = z.string().trim().min(1).max(150);
const topic = z.object({
  id, subjectId:id, mainTopic:z.string().trim().min(1).max(250), subtopic:z.string().max(250).default(''),
  bulletText:z.string().trim().min(1).max(2000), status:z.enum(['Red','Amber','Green']).nullish(),
  comment:z.string().max(20000).default(''), done:z.boolean().optional(),
});
const paper = z.object({
  id, subjectId:id, paper:z.string().trim().min(1).max(160), year:z.number().int(),
  session:z.enum(['May/June','Oct/Nov','Feb/Mar','Specimen']), variant:z.string().max(16).optional(),
  completed:z.boolean(), rawScore:z.number().optional(), score:z.number().optional(), totalMarks:z.number(),
  attemptDate:z.string().optional(), createdAt:z.string(), durationUsed:z.number().optional(),
  notes:z.string().max(20000).optional(), comment:z.string().max(20000).optional(),
});
const state = z.object({
  subjects:z.array(z.object({id,name:z.string().min(1).max(150)})).max(100),
  bullets:z.array(topic).max(5000), pastPapers:z.array(paper).max(5000),
});
const backup = z.union([z.object({version:z.number().int().min(1).max(4),app:z.literal('study-buddy-hub'),data:state}).transform(v => v.data),state]);
export type Legacy = z.infer<typeof state>;

export function parseBackup(text:string): Legacy {
  if (text.length > 5_000_000) throw new StudyError('Choose a previous backup smaller than 5 MB.');
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new StudyError('This file is not valid JSON.'); }
  const result = backup.safeParse(value);
  if (!result.success) throw new StudyError('Choose an earlier Study Buddy Hub JSON backup with subjects, bullets and past papers.');
  const data = result.data;
  const known = new Set(data.subjects.map(s => s.id));
  for (const rows of [data.subjects,data.bullets,data.pastPapers]) {
    if (new Set(rows.map(r => r.id)).size !== rows.length) throw new StudyError('The backup has duplicate record IDs. Check the source file.');
  }
  if ([...data.bullets,...data.pastPapers].some(r => !known.has(r.subjectId))) throw new StudyError('A backup record has no matching subject.');
  return data;
}

const sessions = {'May/June':'may_jun','Oct/Nov':'oct_nov','Feb/Mar':'feb_mar',Specimen:'other'} as const;

export function legacyPaper(row: Legacy['pastPapers'][number]): PaperInput {
  const mark = row.rawScore ?? row.score;
  if (row.completed && mark === undefined) throw new StudyError('A completed paper has no mark. Correct the backup first.');
  if (!row.completed && mark !== undefined && mark !== 0) throw new StudyError('A planned paper has a score. Resolve its status before importing.');
  return validatePaper({
    name:row.paper, year:row.year, componentId:null, variant:row.variant ?? '', session:sessions[row.session],
    score:row.completed ? mark : null, maximum:row.totalMarks, duration:row.durationUsed ?? null,
    notes:row.notes ?? row.comment ?? '', date:(row.attemptDate || row.createdAt).slice(0,10),
  });
}

// An operation is stable for this account, destination and original record.
// Never take an owner or a target database UUID from a file.
async function operation(parts:string[]) {
  const bytes = new TextEncoder().encode(JSON.stringify(parts));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  hash[6] = (hash[6] & 15) | 128;
  hash[8] = (hash[8] & 63) | 128;
  return Array.from(hash.slice(0,16), (n,i) => ([4,6,8,10].includes(i) ? '-' : '') + n.toString(16).padStart(2,'0')).join('');
}

export function selectedRecords(backup:Legacy, source:string) {
  const bullets = backup.bullets.filter(row => row.subjectId === source);
  const papers = backup.pastPapers.filter(row => row.subjectId === source).map(row => ({id:row.id, input:legacyPaper(row)}));
  if (bullets.length + papers.length > 1000) throw new StudyError('Split the source into backups of 1,000 records or fewer per subject.');
  if (new Set(bullets.map(topicKey)).size !== bullets.length) throw new StudyError('Some outcomes are identical. Give each a distinct name before importing.');
  return {bullets,papers};
}

export async function importLegacy({user,data,topics,subjects}:Workspace, target:ActiveSubject, backup:Legacy, source:string) {
  const subject = target.userSubjectId;
  if (!subjects.some(s => s.userSubjectId === subject)) throw new StudyError('Choose an active destination.');
  const {bullets,papers} = selectedRecords(backup, source);
  if (!bullets.length && !papers.length) throw new StudyError('There are no records for this source.');
  const op = (kind:string,id:string) => operation(['legacy-v1',user,subject,source,kind,id]);
  const active = topics.filter(t => t.node.user_subject_id === subject);
  const previous = new Map(active.filter(t => t.node.source_type === 'legacy').map(t => [t.node.source_key,t]));
  const entries = await Promise.all(bullets.map(async row => ({row,key:await op('topic',row.id)})));
  const fresh = entries.filter(e => !previous.has(e.key));
  const prepared = prepareTopics(user, subject, data.nodes, fresh.map(e => e.row), 'legacy');
  if (prepared.skipped) throw new StudyError('The destination contains matching outcomes. Choose a separate subject to preserve both versions.');
  const outcomes = prepared.rows.filter(r => r.node_type === 'learning_outcome');
  outcomes.forEach((row,i) => { row.source_key = fresh[i].key; row.client_operation_id = fresh[i].key; });
  const targets = new Map(outcomes.map(n => [n.source_key,n.id]));
  if (outcomes.length) await checked(supabase.from('custom_syllabus_nodes').insert(prepared.rows));
  for (const {row,key} of entries) {
    const saved = previous.get(key);
    const node = saved?.id ?? targets.get(key);
    if (!node) throw new StudyError('Check the saved outcomes before retrying.');
    const common = { p_user_subject_id:subject,p_custom_syllabus_node_id:node,p_syllabus_node_id:null,p_base_version:0 };
    if (row.status && !saved?.progress) await checked(supabase.rpc('set_syllabus_progress',{
      ...common, p_confidence_status:normalize(row.status), p_client_operation_id:await op('rating',row.id),
    }));
    if (row.comment.trim() && !saved?.note) await checked(supabase.rpc('set_syllabus_note',{
      ...common, p_content:row.comment,p_client_operation_id:await op('note',row.id),
    }));
  }
  const done = new Set([...data.attempts,...data.events].map(r => r.client_operation_id));
  for (const {id,input} of papers) {
    const key = await op('paper',id);
    if (!done.has(key)) await savePaper(user,subject,input,key);
  }
}
