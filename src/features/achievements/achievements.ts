import { dayDistance, type Topic, type Workspace } from '@/features/study/model';
import { byChapter } from '@/features/study/stages';
import type { Times } from './ledger';

/**
 * What a student can achieve, worked out from saved records only.
 *
 * An outcome counts when it is rated confident. A chapter or subject is complete when every outcome
 * listed in it is, whatever its stage. A paper counts when it has a mark. Archived subjects don't count.
 */
export const outcomeMilestones = [1, 10, 25, 50, 100];
export const paperMilestones = [1, 5, 10, 25];

type Count<Kind> = { code: string; kind: Kind; count: number };
type Whole<Kind> = { code: string; kind: Kind; id: string; name: string };
export type Achievement = Count<'outcomes'> | Count<'streak'> | Count<'papers'> | Whole<'chapter'> | Whole<'subject'>;

type Records = Pick<Workspace, 'subjects' | 'topics' | 'data'>;

/**
 * What the records show now, each with the time of the save that earned it. The database works out the same in
 * private.reached_milestones and adds streaks. This is for a server without it. Change both together.
 */
export function achieved({ subjects, topics, data }: Records): Times {
  const found: Times = {};
  // Oldest first. An outcome that isn't rated confident has no time and comes before all others.
  const times = (rows: Topic[]) => rows.map(({ status, progress }) =>
    status === 'Green' ? progress.last_reviewed_at ?? progress.created_at : '').sort();
  const count = (kind: string, goals: number[], all: string[]) => {
    for (const goal of goals) if (all.length >= goal) found[kind + ':' + goal] = all[goal - 1];
  };
  const complete = (code: string, rows: Topic[]) => {
    const all = times(rows);
    if (all[0]) found[code] = all[all.length - 1];
  };
  count('outcomes', outcomeMilestones, times(topics).filter(time => time));
  count('papers', paperMilestones, data.attempts.filter(row => row.score !== null).map(row => row.created_at).sort());
  for (const [id, rows] of byChapter(topics)) {
    // An outcome without a chapter stands under its own ID and isn't a chapter.
    if (id !== rows[0].id) complete('chapter:' + id, rows);
  }
  for (const subject of subjects) complete('subject:' + subject.userSubjectId, topics.filter(topic => topic.subjectId === subject.id));
  return found;
}

/** The achievement behind a code, with the name from the records. Null if they don't hold it any more. */
export function describe(code: string, { subjects, topics }: Pick<Records, 'subjects' | 'topics'>): Achievement | null {
  const [kind, value] = code.split(':');
  if (kind === 'outcomes' || kind === 'papers' || kind === 'streak') return { code, kind, count: Number(value) };
  const name = kind === 'chapter' ? topics.find(topic => topic.chapterId === value)?.mainTopic
    : kind === 'subject' ? subjects.find(subject => subject.userSubjectId === value)?.name : undefined;
  return name ? { code, kind: kind as 'chapter' | 'subject', id: value, name } : null;
}

export type DeadlineResult = 'early' | 'on time' | 'late' | 'none';

/** Deadlines are whole days, compared with the student's own date. One that was already ticked off says nothing about today. */
export function deadlineResult(chapter: string, { deadlines }: Pick<Workspace['data'], 'deadlines'>, today: string): DeadlineResult {
  const planned = deadlines.find(row => row.custom_syllabus_node_id === chapter && row.status === 'planned');
  if (!planned) return 'none';
  const left = dayDistance(planned.due_at, today);
  return left > 0 ? 'early' : left === 0 ? 'on time' : 'late';
}
