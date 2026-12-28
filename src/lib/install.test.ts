import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const key = 'study-tracker:install-invitation';
const agents = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0 Mobile/15E148 Safari/604.1',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  oldMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15',
  firefoxAndroid: 'Mozilla/5.0 (Android 15; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
};
let standalone = false;

/** Each test starts like a new visit: the module's own memory is empty. */
const visit = () => { vi.resetModules(); return import('./install'); };
function device(agent: string, touch = 0, platform = 'Win32') {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent);
  Object.defineProperty(navigator, 'platform', { value: platform, configurable: true });
  Object.defineProperty(navigator, 'maxTouchPoints', { value: touch, configurable: true });
}
function offer(prompt: () => Promise<unknown>, outcome = 'accepted') {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: vi.fn(prompt), userChoice: Promise.resolve({ outcome }) });
  window.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  localStorage.clear();
  standalone = false;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: standalone && query.includes('standalone') }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const name of ['platform', 'maxTouchPoints', 'standalone']) Reflect.deleteProperty(navigator, name);
  Reflect.deleteProperty(window, 'onbeforeinstallprompt');
});

describe('manual steps', () => {
  it.each([
    ['iPhone', agents.iphone, 5, 'iPhone', 'ios'],
    ['Chrome on iPhone', agents.iphoneChrome, 5, 'iPhone', 'ios'],
    ['iPad that asks for desktop pages', agents.mac, 5, 'MacIntel', 'ios'],
    ['Safari on a Mac', agents.mac, 0, 'MacIntel', 'mac'],
    ['Safari 16 on a Mac', agents.oldMac, 0, 'MacIntel', null],
    ['Firefox on Android', agents.firefoxAndroid, 5, 'Linux aarch64', 'android'],
    ['Firefox on a computer', agents.firefox, 0, 'Win32', null],
  ])('%s', async (_name, agent, touch, platform, expected) => {
    device(agent, touch, platform);
    expect((await visit()).manualGuide()).toBe(expected);
  });

  it('leaves browsers with an installation event to that event', async () => {
    device(agents.firefoxAndroid, 5);
    Object.defineProperty(window, 'onbeforeinstallprompt', { value: null, configurable: true });
    expect((await visit()).manualGuide()).toBeNull();
  });
});

describe('offer from the browser', () => {
  it('holds back the browser’s banner and opens its dialog once', async () => {
    const { install } = await visit();
    expect(await install()).toBe('unavailable');
    const event = offer(async () => undefined);
    expect(event.defaultPrevented).toBe(true);
    expect(event.prompt).not.toHaveBeenCalled();
    expect(await install()).toBe('accepted');
    expect(await install()).toBe('unavailable');
    expect(event.prompt).toHaveBeenCalledTimes(1);
  });

  it('reports a cancelled and a refused dialog', async () => {
    const { install } = await visit();
    offer(async () => undefined, 'dismissed');
    expect(await install()).toBe('dismissed');
    offer(async () => { throw new DOMException('No gesture', 'NotAllowedError'); });
    expect(await install()).toBe('unavailable');
  });

  it('keeps a newer offer that arrives while the dialog is open', async () => {
    const { install } = await visit();
    let newer: ReturnType<typeof offer>;
    offer(async () => { newer = offer(async () => undefined); }, 'dismissed');
    await install();
    expect(await install()).toBe('accepted');
    expect(newer.prompt).toHaveBeenCalledTimes(1);
  });
});

describe('when to invite', () => {
  it('stays quiet for 90 days after an answer', async () => {
    vi.useFakeTimers({ now: new Date('2027-01-01T08:00:00Z') });
    const first = await visit();
    expect(first.mayInvite()).toBe(true);
    first.stopInviting();
    expect(first.mayInvite()).toBe(false);
    vi.setSystemTime(new Date('2027-03-31T08:00:00Z'));
    expect((await visit()).mayInvite()).toBe(false);
    vi.setSystemTime(new Date('2027-04-02T08:00:00Z'));
    expect((await visit()).mayInvite()).toBe(true);
  });

  it('stays quiet after an installation, also one from the browser’s menu', async () => {
    await visit();
    window.dispatchEvent(new Event('appinstalled'));
    expect((await visit()).mayInvite()).toBe(false);
  });

  it('never invites inside the installed app', async () => {
    standalone = true;
    expect((await visit()).mayInvite()).toBe(false);
    standalone = false;
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    expect((await visit()).mayInvite()).toBe(false);
  });

  it('copes with unreadable and blocked storage', async () => {
    localStorage.setItem(key, 'not a date');
    expect((await visit()).mayInvite()).toBe(true);
    vi.stubGlobal('localStorage', { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } });
    const { mayInvite, stopInviting } = await visit();
    expect(mayInvite()).toBe(true);
    stopInviting();
    expect(mayInvite()).toBe(false);
  });
});
