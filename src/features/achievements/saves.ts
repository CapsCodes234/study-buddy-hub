/**
 * The saves of this visit that can earn something, each known by the time the server gave it.
 *
 * The server stores one time with everything that a save changes, and keeps with every achievement the time of the
 * save that earned it. So this tab knows its own achievements from those of another device, an import or last month,
 * whoever asks first and however often. A visit ends when the page closes or the account leaves.
 */
let visit = new Set<string>();

/**
 * Remembers a save once it has succeeded. If the account has left by then, it goes with the visit in which it began.
 * The save itself is untouched: without a time there is only no message.
 */
export async function noteSave<T>(save: Promise<T>, timeOf: (saved: T) => string | undefined) {
  const own = visit;
  const saved = await save;
  const time = timeOf(saved);
  if (time) own.add(time);
  return saved;
}

export const ownSaves = () => [...visit];
export const isOwn = (time: string) => visit.has(time);
/** Everything that these saves earned has been looked at. */
export const settle = (times: string[]) => times.forEach(time => visit.delete(time));
export const endVisit = () => { visit = new Set(); };
