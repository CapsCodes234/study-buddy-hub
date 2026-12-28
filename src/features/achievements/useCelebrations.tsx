import { useEffect, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import type { Workspace } from '@/features/study/model';
import { dateKey } from '@/features/study/model';
import type { AskMilestones, Streaks } from '@/features/streaks/streaks';
import { achieved, deadlineResult, streakGoalsOf, streaksIn, type Achievement, type DeadlineResult } from './achievements';
import { changed, claimsRevision, confirmClaims, forgetClaims, isSaving, studySaves, watchClaims } from './claims';
import { claimShown, knownCodes, note } from './ledger';
import { celebrate } from './messages';

/** What this tab knows about one account, from its first look at the records until the account leaves. */
type Tab = {
  /** Achievements that aren't news here. At the start these are everything the records and this browser's list hold. */
  seen: Set<string>;
  /** Earned by a save of this tab, but not shown yet, with the deadline result of that moment. */
  earned: Map<string, { item: Achievement; deadline: DeadlineResult }>;
  /** Study saves of this tab whose streak has been looked at. */
  settled: number;
  shown: Set<string>;
  asking: boolean;
  again: boolean;
  failures: number;
  left: AbortController;
};
const tabs = new Map<string, Tab>();
let messages: (string | number)[] = [];
const retryDelay = 5_000;

function show(user: string, tab: Tab, items: Achievement[], deadlines: Map<string, DeadlineResult>) {
  const fresh = items.filter(item => !tab.shown.has(item.code));
  fresh.forEach(item => tab.shown.add(item.code));
  const message = celebrate(fresh, chapter => deadlines.get('chapter:' + chapter) ?? 'none');
  if (!message) return;
  messages.push(toast(message.title, {
    description: message.description, duration: 8000, closeButton: true, className: 'celebration',
    classNames: { icon: '!mr-2 !size-6 !justify-center', closeButton: '!size-6' },
    icon: <span aria-hidden className="text-xl leading-none">{message.icon}</span>,
  }));
}

/** Settles what this tab has earned: the account's list decides, or this browser's where the server has none. */
async function settle(user: string, tab: Tab, codes: string[], account: Account | null, ask: AskMilestones) {
  if (tab.asking) { tab.again = true; return; }
  const earned = new Map(tab.earned);
  const saves = studySaves(user);
  // An answer that was requested before the save says nothing about the streak.
  const studied = !!account && saves > tab.settled;
  const current = studied && account.saves >= saves;
  const waiting = current && account.waiting.some(code => code.startsWith('streak:'));
  const missing = account && [...codes, ...streakGoalsOf(account.best)].some(code => !account.milestones.includes(code));
  if (!earned.size && !waiting && (!account || (account.started && !missing))) {
    if (current) tab.settled = saves;
    return;
  }

  tab.asking = true;
  let again = false;
  try {
    const wanted = [...earned.keys()];
    // The save is stored before its claim exists, so this answer includes its streak too, in the same message.
    const fresh = new Set<string>(account ? await ask([...wanted, ...studied ? streakGoalsOf(Infinity) : []], codes, tab.left.signal)
      : await claimShown(user, wanted));
    if (tab.left.signal.aborted) return;
    wanted.forEach(code => tab.earned.delete(code));
    if (studied) tab.settled = saves;
    tab.failures = 0;
    const items = [...earned.values()].map(({ item }) => item).filter(item => fresh.has(item.code));
    show(user, tab, [...items, ...account ? streaksIn([...fresh]) : []], new Map([...earned].map(([code, { deadline }]) => [code, deadline])));
    if (account) void claimShown(user, [...fresh]);
  } catch {
    // What was earned stays, so a short interruption only delays the message. The server gives this device the same answer again.
    if (!tab.left.signal.aborted && (earned.size || studied) && ++tab.failures < 4) setTimeout(changed, retryDelay * tab.failures);
  } finally {
    tab.asking = false;
    again = tab.again;
    tab.again = false;
  }
  if (again && !tab.left.signal.aborted) changed();
}

type Account = Pick<Streaks, 'started' | 'waiting' | 'milestones' | 'best' | 'saves'>;

/**
 * Celebrates what the student has just achieved, once each and only for a save of this tab.
 *
 * `loaded` means that all records have arrived once, so an unfinished load can't look like an empty history.
 * What they show then is history. `ready` means that they are up to date as well.
 *
 * `account` is the list kept by the database. It is undefined until it is known, and null if this server has none.
 * Nothing waits for it: what a save earns in the meantime is kept and shown when the list arrives.
 */
export function useCelebrations({ loaded, ready }: { loaded: boolean; ready: boolean }, { user, subjects, topics, data }: Workspace,
  account: Account | null | undefined, ask: AskMilestones) {
  const revision = useSyncExternalStore(watchClaims, claimsRevision);

  useEffect(() => {
    if (!loaded) return;
    let tab = tabs.get(user);
    // A save needs the loaded workspace, so this first look always comes before the first save.
    if (!tab) {
      tab = { seen: new Set([...knownCodes(user), ...achieved({ subjects, topics, data }).map(item => item.code)]),
        earned: new Map(), settled: 0, shown: new Set(), asking: false, again: false, failures: 0, left: new AbortController() };
      tabs.set(user, tab);
    }
    if (!ready || isSaving(user)) return;

    const items = achieved({ subjects, topics, data });
    const earned = confirmClaims(user, topics, data);
    for (const item of items) {
      if (tab.seen.has(item.code)) continue;
      tab.seen.add(item.code);
      if (earned(item)) tab.earned.set(item.code, { item, deadline: item.kind === 'chapter' ? deadlineResult(item.id, data, dateKey()) : 'none' });
    }
    note(user, tab.seen);
    if (account !== undefined) void settle(user, tab, items.map(item => item.code), account, ask);
  }, [loaded, ready, user, subjects, topics, data, revision, account, ask]);
}

/** Belongs above the pages: a celebration stays while the student moves around, and goes with the account. */
export function useCelebrationsOf(user?: string) {
  useEffect(() => () => {
    tabs.forEach(tab => tab.left.abort());
    tabs.clear();
    messages.forEach(id => toast.dismiss(id));
    messages = [];
    forgetClaims();
  }, [user]);
}
