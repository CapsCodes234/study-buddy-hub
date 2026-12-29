/**
 * Which achievements this browser knows for an account, each with the time of the save that earned it.
 *
 * It says what is new where the server keeps no list, and remembers what was celebrated before it kept one. It holds
 * codes such as "outcomes:10", record IDs and times, no names or other study content. It belongs to one browser
 * profile: another device keeps its own, and clearing the site's data starts a new one.
 */
export type Times = Record<string, string>;
const key = (user: string) => 'study-buddy-hub:achievements:' + user;
const version = 1;
// Keeps the promise for this visit when storage is blocked, full or cleared while the app is open.
const session = new Map<string, Times>();

function read(user: string): Times {
  let stored: { version?: number; codes?: unknown; times?: Times } | null = null;
  try { stored = JSON.parse(localStorage.getItem(key(user))); } catch { /* Unreadable, like missing. */ }
  const codes: string[] = stored?.version === version && Array.isArray(stored.codes) ? stored.codes : [];
  // Version 1.2.5 kept the codes only.
  return { ...Object.fromEntries(codes.map(code => [code, stored.times?.[code] ?? ''])), ...session.get(user) };
}

/** Adds what has been found and returns the whole list. The first time stays, so reaching something again isn't new. */
export function record(user: string, found: Times): Times {
  const known = read(user);
  const list = { ...found, ...known };
  session.set(user, list);
  if (Object.keys(list).length > Object.keys(known).length) try {
    localStorage.setItem(key(user), JSON.stringify({ version, codes: Object.keys(list), times: list }));
  } catch { /* See session. */ }
  return list;
}
