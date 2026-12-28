/**
 * Which achievements this browser already knows for an account.
 *
 * It holds codes such as "outcomes:10" and record IDs, no names or other study content. It belongs to
 * one browser profile: another device keeps its own list, and clearing the site's data starts a new one.
 *
 * Knowing and showing are separate. A tab that only looks on notes what it sees in `codes`. Only a message
 * puts a code into `shown`, so a second tab can't take the message away from the tab whose save earned it.
 */
const key = (user: string) => 'study-buddy-hub:achievements:' + user;
const version = 1;
type Ledger = { codes: Set<string>; shown: Set<string> };
// Keeps the promise for this visit when storage is blocked, full or cleared while the app is open.
const session = new Map<string, Ledger>();

function read(user: string): Ledger {
  const known = session.get(user);
  const list = (value: unknown): string[] => Array.isArray(value) ? value : [];
  let stored: { version?: number; codes?: unknown; shown?: unknown } | null = null;
  try { stored = JSON.parse(localStorage.getItem(key(user))); } catch { /* Unreadable, like missing. */ }
  if (stored?.version !== version) stored = null;
  return { codes: new Set([...list(stored?.codes), ...known?.codes ?? []]), shown: new Set([...list(stored?.shown), ...known?.shown ?? []]) };
}

function add(user: string, codes: Iterable<string>, shown: Iterable<string> = []) {
  const known = read(user);
  const next = { codes: new Set([...known.codes, ...codes, ...shown]), shown: new Set([...known.shown, ...shown]) };
  session.set(user, next);
  try {
    localStorage.setItem(key(user), JSON.stringify({ version, codes: [...next.codes], shown: [...next.shown] }));
  } catch { /* See session. */ }
}

export const knownCodes = (user: string) => read(user).codes;
export const note = (user: string, codes: Iterable<string>) => add(user, codes);

/** Picks the codes that no tab of this browser has shown yet, and marks them as shown. */
export async function claimShown(user: string, codes: string[]) {
  const take = () => {
    const { shown } = read(user);
    const fresh = codes.filter(code => !shown.has(code));
    add(user, [], fresh);
    return fresh;
  };
  // Two tabs of one account take turns, so that only one of them shows an achievement.
  return navigator.locks ? await navigator.locks.request(key(user), take) : take();
}
