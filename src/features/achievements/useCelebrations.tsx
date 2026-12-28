import { useEffect, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import type { Workspace } from '@/features/study/model';
import { dateKey } from '@/features/study/model';
import { achieved, deadlineResult } from './achievements';
import { claimsRevision, confirmClaims, forgetClaims, isSaving, watchClaims } from './claims';
import { record } from './ledger';
import { celebrate } from './messages';

let shown: (string | number)[] = [];

/**
 * Celebrates what the student has just achieved. Runs on records read from the server, and only when all
 * of them have arrived: a failed or unfinished load must not look like an empty history.
 */
export function useCelebrations(ready: boolean, { user, subjects, topics, data }: Workspace) {
  const revision = useSyncExternalStore(watchClaims, claimsRevision);

  useEffect(() => {
    if (!ready || isSaving(user)) return;
    let current = true;
    let items: ReturnType<typeof achieved> = [];
    let earned: ReturnType<typeof confirmClaims> = () => false;
    void record(user, () => {
      // Newer records or another account have taken over while this waited for its turn.
      if (!current) return null;
      items = achieved({ subjects, topics, data });
      earned = confirmClaims(user, topics, data);
      return items.map(item => item.code);
    }, (fresh, first) => {
      if (first) return;
      const codes = new Set(fresh);
      const message = celebrate(items.filter(item => codes.has(item.code) && earned(item)),
        chapter => deadlineResult(chapter, data, dateKey()));
      if (!message) return;
      shown.push(toast(message.title, {
        description: message.description, duration: 8000, closeButton: true, className: 'celebration',
        classNames: { icon: '!mr-2 !size-6 !justify-center', closeButton: '!size-6' },
        icon: <span aria-hidden className="text-xl leading-none">{message.icon}</span>,
      }));
    }).catch(() => undefined);
    return () => { current = false; };
  }, [ready, user, subjects, topics, data, revision]);

}

/** Belongs above the pages: a celebration stays while the student moves around, and goes with the account. */
export function useCelebrationsOf(user?: string) {
  useEffect(() => () => {
    shown.forEach(id => toast.dismiss(id));
    shown = [];
    forgetClaims();
  }, [user]);
}
