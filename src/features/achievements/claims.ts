import type { StudyData, Topic } from '@/features/study/model';
import type { Achievement } from './achievements';

/**
 * Connects an achievement with the save that earned it.
 *
 * Records also change without the student doing anything here: another device, an import, a restored
 * subject. Only a rating or a marked paper that this tab saved can be celebrated, and only once the
 * records read back from the server contain it.
 */
type Saved = { outcome: string; version: number } | { paper: string };

let waiting: { user: string; saved: Saved }[] = [];
const saving = new Map<string, number>();
const listeners = new Set<() => void>();
let revision = 0;

export function changed() {
  revision++;
  listeners.forEach(listener => listener());
}
export function watchClaims(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const claimsRevision = () => revision;

/** Until it is known whether a save worked, nothing new in the records may be put down to another cause. */
export const isSaving = (user: string) => saving.has(user);

const studied = new Map<string, number>();
/** How many saves of this tab counted as study. Only such a tab may show a streak, never one that just looks on. */
export const studySaves = (user: string) => studied.get(user) ?? 0;

/** A save that can count as study: a rating, a marked paper or a finished task. */
export async function claimStudy<T>(user: string, operation: () => Promise<T>, describe?: (result: T) => Saved) {
  saving.set(user, (saving.get(user) ?? 0) + 1);
  try {
    const result = await operation();
    studied.set(user, studySaves(user) + 1);
    if (describe) waiting.push({ user, saved: describe(result) });
    return result;
  } finally {
    const left = saving.get(user) - 1;
    if (left) saving.set(user, left);
    else saving.delete(user);
    changed();
  }
}
export const claimRating = <T extends { version: number }>(user: string, outcome: string, save: () => Promise<T>) =>
  claimStudy(user, save, row => ({ outcome, version: row.version }));
/** The operation ID is stored with the attempt, so exactly this one is recognised. */
export const claimPaper = <T>(user: string, operation: string, save: () => Promise<T>) => claimStudy(user, save, () => ({ paper: operation }));

export const forgetClaims = () => { waiting = []; studied.clear(); };

/** Takes the claims these records confirm, and returns a test for the achievements they can have earned. */
export function confirmClaims(user: string, topics: Topic[], data: StudyData) {
  let paper = false;
  const rated: Topic[] = [];
  waiting = waiting.filter(({ user: owner, saved }) => {
    if (owner !== user) return true;
    if ('paper' in saved) {
      if (!data.attempts.some(row => row.client_operation_id === saved.paper)) return true;
      paper = true;
      return false;
    }
    const topic = topics.find(item => item.id === saved.outcome);
    // The outcome is gone, for example because its subject was archived.
    if (!topic) return false;
    if (!topic.progress || topic.progress.version < saved.version) return true;
    if (topic.status === 'Green') rated.push(topic);
    return false;
  });
  return (item: Achievement) => {
    if (item.kind === 'papers') return paper;
    if (item.kind === 'outcomes') return rated.length > 0;
    if (item.kind === 'streak') return false; // The server's to give, see useCelebrations.
    return rated.some(topic => item.id === (item.kind === 'chapter' ? topic.chapterId : topic.node.user_subject_id));
  };
}
