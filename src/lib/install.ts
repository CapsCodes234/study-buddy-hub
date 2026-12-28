import { useSyncExternalStore } from 'react';

/** Chromium's event. TypeScript's DOM types don't include it. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
  readonly userChoice: Promise<{outcome: 'accepted' | 'dismissed'}>;
}
/** Browsers that can install the app but leave it to their own menus. */
export type Guide = 'ios' | 'mac' | 'android';

const quietKey = 'study-tracker:install-invitation';
const quietTime = 90 * 24 * 60 * 60 * 1000;

let state: {offer: InstallPromptEvent | null; installed: boolean} = {offer: null, installed: false};
let answered = false;
const listeners = new Set<() => void>();

function update(change: Partial<typeof state>) {
  state = {...state, ...change};
  listeners.forEach(listener => listener());
}

// The browser sends its offer once, often before the page is drawn, so main.tsx loads this file first.
window.addEventListener('beforeinstallprompt', event => {
  // The app invites on its landing page only. This keeps the browser's own banner off the forms.
  event.preventDefault();
  update({offer: event as InstallPromptEvent, installed: false});
});
window.addEventListener('appinstalled', () => {
  stopInviting();
  update({offer: null, installed: true});
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const useInstall = () => useSyncExternalStore(subscribe, () => state);

/** Opens the browser's own dialog. Call it from a click: browsers refuse it otherwise. */
export async function install(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const {offer} = state;
  if (!offer) return 'unavailable';
  try {
    await offer.prompt();
    return (await offer.userChoice).outcome;
  } catch {
    return 'unavailable';
  } finally {
    // Each offer works once. The browser may already have sent a new one.
    if (state.offer === offer) update({offer: null});
  }
}

export const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Whether this window is the installed app. */
export const runsInstalled = () => !!(navigator as Navigator & {standalone?: boolean}).standalone ||
  !!window.matchMedia?.('(display-mode: standalone)').matches;

/**
 * Which manual steps fit this browser. Null means that it either sends an offer or can't install the app.
 * No offer from a browser that supports them usually means that the app is installed already.
 */
export function manualGuide(): Guide | null {
  if (isIos()) return 'ios';
  if ('onbeforeinstallprompt' in window) return null;
  const agent = navigator.userAgent;
  if (/Android/.test(agent) && /Firefox\//.test(agent)) return 'android';
  // Add to Dock came with Safari 17.
  const safari = /Macintosh.* Version\/(\d+)\S* Safari\//.exec(agent);
  return safari && Number(safari[1]) >= 17 ? 'mac' : null;
}

export function mayInvite() {
  if (answered || runsInstalled()) return false;
  try {
    const since = Date.now() - Number(localStorage.getItem(quietKey) ?? -Infinity);
    return !(Math.abs(since) < quietTime);
  } catch { return true; }
}

/** Keeps the invitation away for 90 days, or until the next visit if the browser stores nothing. */
export function stopInviting() {
  answered = true;
  try { localStorage.setItem(quietKey, String(Date.now())); } catch { /* Storage can be blocked. */ }
}
