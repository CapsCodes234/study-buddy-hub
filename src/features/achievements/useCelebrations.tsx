import { useEffect, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import type { Workspace } from '@/features/study/model';
import { dateKey } from '@/features/study/model';
import type { Streaks } from '@/features/streaks/streaks';
import { achieved, deadlineResult, streaksIn, type Achievement } from './achievements';
import { claimsRevision, confirmClaims, forgetClaims, isSaving, watchClaims } from './claims';
import { record } from './ledger';
import { celebrate } from './messages';

let shown: (string | number)[] = [];
/** Rises when the account changes, so an answer that comes later isn't shown to the next student. */
let visit = 0;
/** Requests of this tab go one after the other, so the one with the student's save behind it comes first. */
let last: Promise<unknown> = Promise.resolve();

/**
 * Celebrates what the student has just achieved. Runs on records read from the server, and only when all
 * of them have arrived: a failed or unfinished load must not look like an empty history.
 *
 * The account's own list decides what is new, on one device only. It is undefined until it is known, and
 * null if this server has none. Then this browser's list decides alone. Where both exist, the browser's
 * list can only silence something.
 */
export function useCelebrations(ready: boolean, { user, subjects, topics, data }: Workspace,
  account: Pick<Streaks, 'started' | 'waiting' | 'milestones'> | null | undefined, take: (codes: string[]) => Promise<string[]>) {
  const revision = useSyncExternalStore(watchClaims, claimsRevision);

  useEffect(() => {
    if (!ready || account === undefined || isSaving(user)) return;
    let current = true;
    const started = visit;

    async function run() {
      let items: Achievement[] = [];
      let earned: ReturnType<typeof confirmClaims> = () => false;
      const look = () => {
        items = achieved({ subjects, topics, data });
        earned = confirmClaims(user, topics, data);
      };
      let fresh: Set<string> | undefined;
      if (account) {
        look();
        const codes = items.map(item => item.code);
        // Without an answer nothing is shown. The achievement is recorded at the next chance.
        let news: string[] = [];
        if (!account.started || account.waiting || codes.some(code => !account.milestones.includes(code))) {
          const request = last.then(() => take(codes));
          last = request.catch(() => undefined);
          news = await request;
        }
        fresh = new Set(news);
        items = [...items, ...streaksIn(news)];
      }
      await record(user, () => {
        if (!account) {
          // Newer records or another account have taken over while this waited for its turn.
          if (!current) return null;
          look();
        }
        return items.map(item => item.code);
      }, (unseen, first) => {
        if (visit !== started || (first && !fresh)) return;
        const codes = new Set(fresh ? unseen.filter(code => fresh.has(code)) : unseen);
        const message = celebrate(items.filter(item => codes.has(item.code) && earned(item)),
          chapter => deadlineResult(chapter, data, dateKey()));
        if (!message) return;
        shown.push(toast(message.title, {
          description: message.description, duration: 8000, closeButton: true, className: 'celebration',
          classNames: { icon: '!mr-2 !size-6 !justify-center', closeButton: '!size-6' },
          icon: <span aria-hidden className="text-xl leading-none">{message.icon}</span>,
        }));
      });
    }
    void run().catch(() => undefined);
    return () => { current = false; };
  }, [ready, user, subjects, topics, data, revision, account, take]);
}

/** Belongs above the pages: a celebration stays while the student moves around, and goes with the account. */
export function useCelebrationsOf(user?: string) {
  useEffect(() => () => {
    visit++;
    shown.forEach(id => toast.dismiss(id));
    shown = [];
    forgetClaims();
  }, [user]);
}
