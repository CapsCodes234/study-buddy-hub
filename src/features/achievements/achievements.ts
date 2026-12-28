import { dayDistance, type Workspace } from '@/features/study/model';
import { byChapter } from '@/features/study/stages';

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

/** Every achievement the records satisfy now. The codes hold numbers and record IDs, never names. */
export function achieved({ subjects, topics, data }: Records): Achievement[] {
  const found: Achievement[] = [];
  const confident = topics.filter(topic => topic.status === 'Green').length;
  const marked = data.attempts.filter(row => row.score !== null).length;
  for (const count of outcomeMilestones) if (confident >= count) found.push({ code: 'outcomes:' + count, kind: 'outcomes', count });
  for (const count of paperMilestones) if (marked >= count) found.push({ code: 'papers:' + count, kind: 'papers', count });
  for (const [id, rows] of byChapter(topics)) {
    // An outcome without a chapter stands under its own ID and isn't a chapter.
    if (id !== rows[0].id && rows.every(topic => topic.status === 'Green')) {
      found.push({ code: 'chapter:' + id, kind: 'chapter', id, name: rows[0].mainTopic });
    }
  }
  for (const subject of subjects) {
    const rows = topics.filter(topic => topic.subjectId === subject.id);
    if (rows.length && rows.every(topic => topic.status === 'Green')) {
      found.push({ code: 'subject:' + subject.userSubjectId, kind: 'subject', id: subject.userSubjectId, name: subject.name });
    }
  }
  return found;
}

export const streakMilestones = [7, 14, 30, 60, 100];
/** The codes of the streaks that this many days in a row have reached. */
export const streakGoalsOf = (days: number) => streakMilestones.filter(goal => days >= goal).map(goal => 'streak:' + goal);
/** Streaks are counted by the server, so they arrive as codes. */
export const streaksIn = (codes: string[]): Achievement[] => codes.filter(code => code.startsWith('streak:'))
  .map(code => ({ code, kind: 'streak', count: Number(code.slice(7)) }));

export type DeadlineResult = 'early' | 'on time' | 'late' | 'none';

/** Deadlines are whole days, compared with the student's own date. One that was already ticked off says nothing about today. */
export function deadlineResult(chapter: string, { deadlines }: Pick<Workspace['data'], 'deadlines'>, today: string): DeadlineResult {
  const planned = deadlines.find(row => row.custom_syllabus_node_id === chapter && row.status === 'planned');
  if (!planned) return 'none';
  const left = dayDistance(planned.due_at, today);
  return left > 0 ? 'early' : left === 0 ? 'on time' : 'late';
}
