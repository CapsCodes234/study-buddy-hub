import { useEffect } from 'react';
import { toast } from 'sonner';
import { dateKey, type Workspace } from '@/features/study/model';
import type { StreakAnswer } from '@/features/streaks/useStreaks';
import { achieved, deadlineResult, describe } from './achievements';
import { record } from './ledger';
import { celebrate } from './messages';
import { endVisit, isOwn, settle } from './saves';

let messages: (string | number)[] = [];

/**
 * Celebrates what a save of this tab has just earned.
 *
 * Every achievement carries the time of the save that earned it. If that is a save of this visit, it is news here.
 * Work of another device, an import or an earlier time never is. A save is looked at once: by the first answer that
 * was requested after it. Until one arrives nothing is lost, and a repeated or older answer has nothing to add.
 *
 * `ready` means that all records are there and up to date.
 */
export function useCelebrations(ready: boolean, { user, subjects, topics, data }: Workspace, answer?: StreakAnswer) {
  useEffect(() => {
    if (!ready || !answer) return;
    const list = record(user, answer.streaks?.milestones ?? achieved({ subjects, topics, data }));
    const earned = Object.keys(list).filter(code => isOwn(list[code]));
    settle([...answer.saves, ...earned.map(code => list[code])]);
    const items = earned.flatMap(code => describe(code, { subjects, topics }) ?? [])
      // The answer can come days late. A streak that has ended since is no news.
      .filter(item => item.kind !== 'streak' || answer.streaks?.current >= item.count);
    // A deadline is compared with the day on which the chapter was finished.
    const message = celebrate(items, id => deadlineResult(id, data, dateKey(new Date(list['chapter:' + id]))));
    if (!message) return;
    messages.push(toast(message.title, {
      description: message.description, duration: 8000, closeButton: true, className: 'celebration',
      classNames: { icon: '!mr-2 !size-6 !justify-center', closeButton: '!size-6' },
      icon: <span aria-hidden className="text-xl leading-none">{message.icon}</span>,
    }));
  }, [ready, user, subjects, topics, data, answer]);
}

/** Belongs above the pages: a celebration stays while the student moves around, and goes with the account. */
export function useCelebrationsOf(user?: string) {
  useEffect(() => () => {
    endVisit();
    messages.forEach(id => toast.dismiss(id));
    messages = [];
  }, [user]);
}
