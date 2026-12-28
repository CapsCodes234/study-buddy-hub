/**
 * Which achievements this browser already knows for an account, so that each is celebrated once.
 *
 * It holds codes such as "outcomes:10" and record IDs, no names or other study content. It belongs to
 * one browser profile: another device keeps its own list, and clearing the site's data starts a new one.
 */
const key = (user: string) => 'study-buddy-hub:achievements:' + user;
const version = 1;
// Keeps the promise for this visit when storage is blocked, full or cleared while the app is open.
const session = new Map<string, Set<string>>();

function read(user: string): Set<string> | null {
  const known = session.get(user);
  try {
    const stored = JSON.parse(localStorage.getItem(key(user)));
    if (stored?.version === version && Array.isArray(stored.codes)) return new Set([...stored.codes, ...known ?? []]);
  } catch { /* Unreadable, like missing. */ }
  return known ?? null;
}

function write(user: string, codes: Set<string>) {
  session.set(user, codes);
  try { localStorage.setItem(key(user), JSON.stringify({ version, codes: [...codes] })); } catch { /* See session. */ }
}

/**
 * Adds codes and passes on the new ones. On the first visit there is no list yet: what the student has
 * already achieved is noted without calling it new, so `first` is true.
 */
export async function record(user: string, take: () => string[] | null, added: (fresh: string[], first: boolean) => void) {
  const update = () => {
    const codes = take();
    if (!codes) return;
    const known = read(user);
    const fresh = codes.filter(code => !known?.has(code));
    if (!known || fresh.length) write(user, new Set([...known ?? [], ...codes]));
    else session.set(user, known);
    added(fresh, !known);
  };
  // Two tabs of one account take turns, so that only one of them finds an achievement new.
  if (navigator.locks) await navigator.locks.request(key(user), update);
  else update();
}
