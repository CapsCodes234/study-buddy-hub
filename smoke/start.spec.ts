import AxeBuilder from '@axe-core/playwright';
import type { Page, Route } from '@playwright/test';
import { api, Backend, credentials, returningStudent, uid } from './backend';
import { expect, test, visit } from './test';

// What a student sees when requests fail while the app opens. AuthProvider.test.tsx covers their exact timing.
const records = api + '/rest/v1/**';
const profiles = api + '/rest/v1/profiles*';
const tables = ['profiles', 'user_subjects', 'custom_syllabus_nodes', 'syllabus_notes', 'user_syllabus_progress', 'paper_attempts',
  'custom_components', 'chapter_deadlines', 'calendar_events', 'weekly_reflections'];

const starts = new RegExp('/(' + [...tables, 'catalogue_subjects'].join('|') + ')$');

type Answer = (route: Route) => Promise<void>;
const reply = (status: number, body: unknown): Answer => route => route.fulfill({
  status, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
  contentType: 'application/json', body: JSON.stringify(body),
});
const refuse = (status: number, code: string, message: string) => reply(status, { code, message, details: null, hint: null });
const lost: Answer = route => route.abort('connectionfailed');

/** Fails the first read of each table and lets everything else through. The app never repeats a save by itself. */
function once(failure: Answer): Answer {
  const failed = new Set<string>();
  return route => {
    const { pathname } = new URL(route.request().url());
    if (failed.has(pathname) || !starts.test(pathname)) return route.fallback();
    failed.add(pathname);
    return failure(route);
  };
}

/** Counts the requests for each table. */
function count(page: Page) {
  const asked: Record<string, number> = {};
  page.on('request', request => {
    const { origin, pathname } = new URL(request.url());
    const table = pathname.split('/').pop();
    if (origin === api && request.method() === 'GET' && tables.includes(table)) asked[table] = (asked[table] ?? 0) + 1;
  });
  return asked;
}
const each = (n: number) => Object.fromEntries(tables.map(table => [table, n]));

/** Lets time pass on a simulated clock, in steps, so that answers can arrive in between. */
async function pass(page: Page, seconds: number) {
  for (let i = 0; i < seconds; i++) {
    await page.clock.runFor(1_000);
    await page.waitForTimeout(40);
  }
}

/** The message fits a narrow screen and is accessible in both themes. */
async function checkMessage(page: Page) {
  const size = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 700 });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map(violation => violation.id)).toEqual([]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize(size);
}

const welcome = (page: Page) => page.getByRole('heading', { level: 1, name: 'Welcome, Sample' });
const notice = (page: Page, heading: string) => page.getByRole('alert').getByRole('heading', { name: heading, exact: true });
const hasSignIn = (page: Page) => page.evaluate(() => Object.keys(localStorage).some(key => key.endsWith('-auth-token')));

for (const [name, failure] of [
  ['the clock of the data service lags', refuse(401, 'PGRST303', 'JWT issued at future')],
  ['the server has an error', reply(500, { message: 'Fixture failure' })],
  ['the connection drops', lost],
] as [string, Answer][]) {
  test('opens after one more attempt when ' + name, async ({ page }) => {
    const asked = count(page);
    await page.route(records, once(failure));
    await visit(page, '/');
    await expect(page.getByRole('status')).toHaveText('Something didn’t load. Trying again…');
    await expect(welcome(page)).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(asked).toEqual(each(2));
  });
}

test('stops after the second failure, keeps the sign-in and opens on Retry', async ({ page }) => {
  const asked = count(page);
  let down = true;
  await page.route(records, route => down ? lost(route) : route.fallback());
  await page.clock.install();
  await visit(page, '/');
  await expect(notice(page, 'We couldn’t open your workspace')).toBeVisible();
  await page.clock.runFor(600_000);
  expect(asked).toEqual(each(2));
  expect(await hasSignIn(page)).toBe(true);
  await checkMessage(page);

  down = false;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(welcome(page)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(asked).toEqual(each(3));
});

test('opens by itself when the device is back online', async ({ page }) => {
  const asked = count(page);
  await page.addInitScript(() => {
    let online = false;
    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => online });
    window.addEventListener('fixture-online', () => { online = true; window.dispatchEvent(new Event('online')); });
  });
  await page.route(records, async route => await page.evaluate(() => navigator.onLine) ? route.fallback() : lost(route));
  await visit(page, '/');
  await expect(notice(page, 'You’re offline')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Your workspace opens when you’re connected again.');
  expect(asked).toEqual(each(1));
  await checkMessage(page);

  await page.evaluate(() => window.dispatchEvent(new Event('fixture-online')));
  await expect(welcome(page)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(asked).toEqual(each(2));
});

test('says when opening takes long and still opens with the first answer', async ({ page }) => {
  const asked = count(page);
  let answer: () => void;
  const answered = new Promise<void>(done => { answer = done; });
  await page.route(profiles, async route => { await answered; await route.fallback(); });
  await page.clock.install();
  await visit(page, '/');
  const status = page.getByRole('status');
  const long = 'This is taking longer than usual. Check your connection.';
  await expect(status).toHaveText('Opening Study Buddy Hub…');
  await page.clock.runFor(10_500);
  await expect(status).toHaveText(long);
  // Several loading screens follow one another. The last one, which asks for the records, doesn't start over.
  await expect.poll(() => asked.weekly_reflections).toBe(1);
  expect(await status.textContent()).toBe(long);
  answer();
  await expect(welcome(page)).toBeVisible();
  expect(asked).toEqual(each(1));
});

test('a request without an answer can be started again and ends by itself', async ({ page }) => {
  const asked = count(page);
  await page.route(profiles, () => undefined);
  await page.clock.install();
  await visit(page, '/');
  await expect.poll(() => asked.profiles).toBe(1);
  await page.clock.runFor(10_500);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('status')).toHaveText('Opening Study Buddy Hub…');
  await expect.poll(() => asked.profiles).toBe(2);
  await pass(page, 36);
  await expect(notice(page, 'We couldn’t open your workspace')).toBeVisible();
  expect(asked.profiles).toBe(3);
});

for (const { name, refusal, heading } of [
  { name: 'a sign-in that is no longer accepted', refusal: refuse(401, 'PGRST301', 'No suitable key or wrong key type'), heading: 'Sign in again' },
  { name: 'a missing permission', refusal: refuse(403, '42501', 'permission denied for table profiles'), heading: 'This account can’t open these records' },
]) {
  test(name + ' is explained and not repeated', async ({ page }) => {
    const asked = count(page);
    await page.route(records, refusal);
    await visit(page, '/');
    await expect(notice(page, heading)).toBeVisible();
    await page.waitForTimeout(3_000);
    expect(asked).toEqual(each(1));
    await checkMessage(page);
    await page.getByRole('button', { name: 'Sign in again' }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(await hasSignIn(page)).toBe(false);
  });
}

test('an account without a profile is not treated as a failure or a new student', async ({ page }) => {
  const asked = count(page);
  await page.route(profiles, reply(200, []));
  await visit(page, '/', { onboarded: false, tables: {} });
  await expect(notice(page, 'This account has no profile')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get started' })).toHaveCount(0);
  await page.waitForTimeout(3_000);
  expect(asked.profiles).toBe(1);
  await checkMessage(page);
});

test('a new student gets the welcome and the catalogue after failed first requests', async ({ page }) => {
  await page.route(records, once(refuse(401, 'PGRST303', 'JWT issued at future')));
  await visit(page, '/', { onboarded: false, tables: {} });
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByLabel('Mathematics', { exact: true }).check();
  await page.getByRole('button', { name: 'Confirm selection' }).click();
  await expect(page.getByRole('link', { name: 'Open syllabus' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a saved sign-in that can’t be renewed is not shown as signed out', async ({ page }) => {
  let down = true;
  let renewals = 0;
  await new Backend({ tables: returningStudent() }).attach(page);
  await page.route(api + '/auth/v1/token*', route => { renewals++; return down ? lost(route) : route.fallback(); });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('fixture-expired')) return;
    const key = Object.keys(localStorage).find(name => name.endsWith('-auth-token'));
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), expires_at: Math.floor(Date.now() / 1000) - 60 }));
    sessionStorage.setItem('fixture-expired', '1');
  });
  await page.clock.install();
  await page.goto('/');
  await expect.poll(() => renewals).toBeGreaterThan(0);
  await pass(page, 40);
  await expect(page.getByRole('status')).toHaveText('This is taking longer than usual. Check your connection.');
  await expect(page.getByRole('heading')).toHaveCount(0);
  expect(await hasSignIn(page)).toBe(true);
  await checkMessage(page);

  down = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(welcome(page)).toBeVisible();
});

test('records stay on screen when a refresh fails, and Retry asks once', async ({ page }) => {
  const asked = count(page);
  await page.clock.install();
  await visit(page, '/');
  await expect(welcome(page)).toBeVisible();
  let down = true;
  let answer: () => void;
  const answered = new Promise<void>(done => { answer = done; });
  await page.route(records, async route => {
    if (down) return reply(500, { message: 'Fixture failure' })(route);
    await answered;
    await route.fallback();
  });
  // Records older than a minute are refreshed when the student returns to the tab.
  await page.clock.runFor(61_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
  await expect(notice(page, 'We couldn’t refresh your workspace')).toBeVisible();
  await expect(welcome(page)).toBeVisible();
  await expect.poll(() => asked).toEqual(each(3));

  down = false;
  const retry = page.getByRole('alert').getByRole('button');
  await retry.click();
  await expect(retry).toHaveText('Retrying…');
  await expect(retry).toBeDisabled();
  answer();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(asked).toEqual(each(4));
});

test('a refused refresh hides private records and stays refused on focus and reconnect', async ({ page }) => {
  const asked = count(page);
  await page.clock.install();
  await visit(page, '/');
  await expect(welcome(page)).toBeVisible();
  await page.route(profiles, refuse(403, '42501', 'Permission denied'));
  await page.clock.runFor(61_000);
  const focus = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
  await focus();
  const denied = notice(page, 'This account can’t open these records');
  await expect(denied).toBeVisible();
  await expect(welcome(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open account menu' })).toHaveCount(0);
  await focus();
  await page.context().setOffline(true);
  await expect(notice(page, 'You’re offline')).toBeVisible();
  await page.context().setOffline(false);
  await expect(denied).toBeVisible();
  await pass(page, 3);
  expect(asked.profiles).toBe(2);
  await page.unroute(profiles);
  // Losing the connection on a manual retry does not restore access to an old profile.
  await page.route(profiles, lost);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(notice(page, 'We couldn’t open your workspace')).toBeVisible();
  await expect(welcome(page)).toHaveCount(0);
  await page.unroute(profiles);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(welcome(page)).toBeVisible();
  expect(asked.profiles).toBe(5);
});

test('a refused start stays closed when Retry finds no connection', async ({ page }) => {
  await page.route(profiles, refuse(403, '42501', 'Permission denied'));
  await visit(page, '/math');
  const study = page.getByRole('navigation', { name: 'Study' });
  await expect(notice(page, 'This account can’t open these records')).toBeVisible();
  await expect(study).toHaveCount(0);
  await page.unroute(profiles);
  await page.route(profiles, lost);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(notice(page, 'We couldn’t open your workspace')).toBeVisible();
  await expect(study).toHaveCount(0);
  await expect(page).not.toHaveTitle(/Mathematics/);
  await page.unroute(profiles);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(study).toBeVisible();
  await expect(page).toHaveTitle(/Mathematics/);
});

test('a refused save hides the records but keeps the text being typed', async ({ page }) => {
  await visit(page, '/exams?new=task');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Task title')).toBeFocused();
  await page.keyboard.type('Practise vectors');
  // The server's clock is ahead of the device, so it refuses a sign-in that the device still trusts.
  await page.route(records, refuse(401, 'PGRST303', 'JWT expired'));
  await dialog.getByRole('button', { name: 'Save task' }).click();
  await expect(page.locator('#workspace')).toContainText('no longer accepts this sign-in');
  await expect(page.getByText('Redo the vectors worksheet')).toBeHidden();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByLabel('Task title')).toHaveValue('Practise vectors');
  await page.unroute(records);
  await dialog.getByRole('button', { name: 'Save task' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('Practise vectors', { exact: true })).toBeVisible();
});

test('another tab opens too when the new sign-in reaches its storage late', async ({ page, context }) => {
  await visit(page, '/settings');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const other = await context.newPage();
  // The browser announces a sign-in to other tabs and updates their storage separately, in any order.
  await other.addInitScript(channel => {
    const read = Storage.prototype.getItem;
    let late = false;
    Storage.prototype.getItem = function (key) { return late && key === channel ? null : read.call(this, key); };
    new BroadcastChannel(channel).addEventListener('message', ({ data }) => {
      if (data.event === 'SIGNED_OUT') late = true;
      if (data.event === 'SIGNED_IN') setTimeout(() => { late = false; }, 500);
    });
  }, await page.evaluate(() => Object.keys(localStorage).find(key => key.endsWith('-auth-token'))));
  await other.goto('/');
  await expect(other.getByRole('button', { name: 'Open account menu' })).toBeVisible();

  await page.getByRole('button', { name: 'Open account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(other.getByRole('heading', { name: 'Know where you stand' })).toBeVisible();
  await page.getByLabel('Email').fill(credentials.email);
  await page.getByLabel('Password', { exact: true }).fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(other.getByRole('button', { name: 'Open account menu' })).toBeVisible();
  await expect(other.getByRole('alert')).toHaveCount(0);
});

test('a pending request never shows the previous account in another tab', async ({ page, context }) => {
  const backend = await visit(page, '/settings');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  backend.tables.profiles.push({ ...backend.tables.profiles[0], user_id: uid('002'), display_name: 'Second Student' });
  const second = await page.evaluate(id => {
    const session = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(key => key.endsWith('-auth-token'))));
    return { ...session, access_token: 'second', refresh_token: 'second', user: { ...session.user, id, email: 'second@example.com' } };
  }, uid('002'));
  await page.route(api + '/auth/v1/token*', reply(200, second));

  const other = await context.newPage();
  const asked: string[] = [];
  let answer: () => void;
  const answered = new Promise<void>(done => { answer = done; });
  await other.route(profiles, async route => {
    const owner = new URL(route.request().url()).searchParams.get('user_id');
    asked.push(owner);
    if (owner.endsWith(uid('001'))) await answered;
    await route.fallback().catch(() => undefined);
  });
  await other.goto('/');
  await expect.poll(() => asked.length).toBe(1);

  await page.getByRole('button', { name: 'Open account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(other.getByRole('heading', { name: 'Know where you stand' })).toBeVisible();
  await page.getByLabel('Email').fill('second@example.com');
  await page.getByLabel('Password', { exact: true }).fill('Fixture-only-1');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(other.getByRole('heading', { name: 'Select your subjects' })).toBeVisible();
  answer();
  await other.getByRole('button', { name: 'Open account menu' }).click();
  await expect(other.getByRole('menu')).toContainText('Second Student');
  await expect(other.getByText('Sample')).toHaveCount(0);
  expect(asked).toEqual(['eq.' + uid('001'), 'eq.' + uid('002')]);
});
