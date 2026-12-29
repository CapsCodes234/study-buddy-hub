import AxeBuilder from '@axe-core/playwright';
import type { Page, Request } from '@playwright/test';
import { credentials, returningStudent, subjectRow, syllabus, uid, type Backend } from './backend';
import { celebration, expect, messages, phone, test, visit } from './test';

const counter = (page: Page) => page.getByRole('button', { name: /^Study streak/ });
const momentum = (page: Page) => page.getByRole('region', { name: 'Study momentum' });
const rating = (page: Page, outcome: string) => page.getByLabel('Confidence for Outcome ' + outcome, { exact: false });
const saved = (page: Page) => expect(page.getByText('Saving…')).toHaveCount(0);
const summary = (request: Request) => request.url().endsWith('study_summary');
const asked = (backend: Backend) => backend.calls.filter(call => call.method === 'POST' && call.path.endsWith('study_summary')).length;
const before = (days: number, from = 1) => Array.from({ length: days }, (_, i) => i + from);

/** Something that can be let go later. */
const gate = () => { let open: () => void; return { closed: new Promise<void>(done => { open = done; }), open: () => open() }; };
/** Coming back to the app after a while. */
const comeBack = (page: Page) => page.evaluate(() => { const now = Date.now; Date.now = () => now() + 400_000; window.dispatchEvent(new Event('visibilitychange')); });

/** One subject in which the first outcomes are open and all others confident. */
function physics(open: number, chapters = [{ title: 'Kinematics', outcomes: 3 }]) {
  const subject = subjectRow('9702', 1);
  const tables = syllabus(subject.id, chapters);
  const template = tables.user_syllabus_progress[0];
  tables.user_syllabus_progress = tables.custom_syllabus_nodes.filter(row => row.node_type === 'learning_outcome').map((row, i) =>
    ({ ...template, id: uid('310', i), custom_syllabus_node_id: row.id, confidence_status: i < open ? 'amber' : 'green' }));
  return { ...returningStudent(), ...tables, user_subjects: [subject], syllabus_notes: [], chapter_deadlines: [], paper_attempts: [], custom_components: [] };
}
/** The only chapter lacks one confident outcome. */
const almostDone = () => physics(1);
/** One more confident outcome makes ten, in either of two chapters that stay incomplete. */
const nine = () => physics(3, [{ title: 'Kinematics', outcomes: 6 }, { title: 'Waves', outcomes: 6 }]);

test('a new student starts a streak with the first rating of the day', async ({ page }) => {
  const backend = await visit(page, '/');
  await expect(counter(page)).toHaveText('0');
  await expect(momentum(page)).toContainText('Your first streak starts here');
  await page.goto('/physics/syllabus');
  await rating(page, '1.1 ').selectOption('needs_revision');
  await expect(counter(page)).toHaveText('1');
  await expect(counter(page)).toHaveAccessibleName('Study streak: 1 day, today is done');
  // More work on the same day changes nothing.
  await rating(page, '1.2 ').selectOption('confident');
  await saved(page);
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await expect(momentum(page)).toContainText('Day one is done');
  await expect(momentum(page).getByRole('listitem').last()).toContainText('studied');
  await expect(momentum(page)).toContainText('1 day of the last 7 · 1 day of the last 30');
  expect(backend.days.size).toBe(1);
});

test('the details behind the counter, for a streak that needs today', async ({ page }) => {
  await visit(page, '/', { studied: [...before(4), ...before(9, 7), 40] });
  await expect(counter(page)).toHaveText('4');
  await expect(momentum(page)).toContainText('A little study today will keep your streak going.');
  await counter(page).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Study streak' });
  await expect(dialog).toContainText('4-day streak');
  await expect(dialog).toContainText('A little study today will keep your streak going.');
  await expect(dialog.locator('dl')).toHaveText('Best streak9 daysStudy days14TodayNot yet');
  await expect(dialog).toContainText('13 study days in the last 30 days');
  await expect(dialog.getByRole('img', { name: /^Studied on / })).toBeVisible();
  expect((await new AxeBuilder({ page }).include('[role=dialog]').analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(counter(page)).toBeFocused();
});

test('a streak that ended invites a new one', async ({ page }) => {
  await visit(page, '/', { studied: before(8, 2) });
  await expect(counter(page)).toHaveText('0');
  await expect(momentum(page)).toContainText('Ready for a new streak');
  await counter(page).click();
  await expect(page.getByRole('dialog').locator('dl')).toContainText('Best streak8 days');
});

test('only finishing a task counts, not adding one or planning a paper', async ({ page }) => {
  const backend = await visit(page, '/exams');
  await expect(counter(page)).toHaveText('0');
  await page.goto('/exams?new=task');
  const form = page.getByRole('dialog');
  await form.getByLabel('Task title').fill('Read chapter 3');
  await form.getByRole('button', { name: 'Save task' }).click();
  await expect(form).toHaveCount(0);
  await expect(counter(page)).toHaveText('0');
  await page.getByRole('checkbox', { name: 'Complete Revise quadratics' }).click();
  await expect(counter(page)).toHaveText('1');
  expect(backend.days.size).toBe(1);
});

test('a failed save changes nothing', async ({ page }) => {
  const backend = await visit(page, '/physics/syllabus', { studied: before(2) });
  await expect(counter(page)).toHaveText('2');
  backend.fails = request => request.url().includes('set_syllabus_progress');
  await rating(page, '1.1 ').selectOption('needs_revision');
  await expect(page.getByRole('alert').first()).toBeVisible();
  await expect(counter(page)).toHaveText('2');
});

for (const goal of [7, 14, 30, 60, 100]) {
  test('a streak of ' + goal + ' days is celebrated once', async ({ page }) => {
    await visit(page, '/physics/syllabus', { studied: before(goal - 1) });
    await expect(counter(page)).toHaveText(String(goal - 1));
    // Shorter ones were completed by earlier saves.
    await messages(page, 0);
    await rating(page, '1.1 ').selectOption('needs_revision');
    await expect(celebration(page)).toHaveCount(1);
    await expect(celebration(page)).toContainText(goal + '-day study streak!');
    await expect(counter(page)).toHaveText(String(goal));
    await page.reload();
    await expect(counter(page)).toHaveText(String(goal));
    await messages(page, 0);
  });
}

test('one message for a chapter, a subject and a streak from the same save', async ({ page }) => {
  await visit(page, '/physics/syllabus', { tables: almostDone(), studied: before(6) });
  await expect(counter(page)).toHaveText('6');
  await rating(page, '1.1 ').selectOption('confident');
  await expect(celebration(page)).toContainText('Physics Mastered!');
  await expect(celebration(page)).toContainText('a 7-day streak');
  await messages(page, 1);
});

test('another device shows the streak, without a second celebration', async ({ page, browser }) => {
  const backend = await visit(page, '/physics/syllabus', { tables: almostDone(), studied: before(6) });
  await rating(page, '1.1 ').selectOption('confident');
  await expect(celebration(page)).toHaveCount(1);
  const context = await browser.newContext(phone);
  const tablet = await context.newPage();
  await backend.attach(tablet);
  await tablet.goto(new URL('/physics/syllabus', page.url()).href);
  await expect(counter(tablet)).toHaveText('7');
  // Reaching the same achievements again on the other device isn't news either.
  await rating(tablet, '1.1 ').selectOption('needs_revision');
  await saved(tablet);
  await rating(tablet, '1.1 ').selectOption('confident');
  await saved(tablet);
  await messages(tablet, 0);
  await context.close();
});

for (const [when, held] of [['while the streak service has not answered yet', true], ['right after the first answer', false]] as const) {
  test('the first achievement is celebrated ' + when, async ({ page }) => {
    const backend = await visit(page, '/robots.txt', { tables: almostDone() });
    const first = gate();
    if (held) backend.holds = request => summary(request) ? first.closed : undefined;
    await page.goto('/physics/syllabus');
    await rating(page, '1.1 ').selectOption('confident');
    await saved(page);
    if (held) await messages(page, 0);
    first.open();
    await expect(celebration(page)).toContainText('Physics Mastered!');
    // The outcomes that were confident before are history.
    await expect(celebration(page)).not.toContainText('first confident');
    expect(backend.milestones.has('outcomes:1')).toBe(true);
    await messages(page, 1);
  });
}

for (const [order, late] of [['before', true], ['after', false]] as const) {
  test('a device that only looks on, ' + order + ' the message, takes nothing from the one that saved', async ({ page, browser }) => {
    const backend = await visit(page, '/physics/syllabus', { tables: almostDone(), studied: before(6) });
    await expect(counter(page)).toHaveText('6');
    const context = await browser.newContext(phone);
    const tablet = await context.newPage();
    await backend.attach(tablet);
    // This device saves, but reads its records back late.
    const records = gate();
    if (late) backend.holds = request => request.frame().page() === page && request.method() === 'GET' && /user_syllabus_progress/.test(request.url()) ? records.closed : undefined;
    await rating(page, '1.1 ').selectOption('confident');
    await expect.poll(() => backend.days.size).toBe(7);
    if (!late) {
      await expect(celebration(page)).toHaveCount(1);
      // It closes after 8 seconds, and the other device can take longer to open. The pointer on it stops the clock.
      await celebration(page).hover();
    }
    await tablet.goto(new URL('/physics/syllabus', page.url()).href);
    await expect(counter(tablet)).toHaveText('7');
    await expect.poll(() => backend.milestones.has('chapter:' + backend.tables.custom_syllabus_nodes.find(row => row.node_type === 'topic').id)).toBe(true);
    await messages(tablet, 0);
    if (late) expect(await celebration(page).count()).toBe(0);
    records.open();
    await expect(celebration(page)).toContainText('Physics Mastered!');
    await expect(celebration(page)).toContainText('a 7-day streak');
    await messages(page, 1);
    expect(await celebration(tablet).count()).toBe(0);
    await context.close();
  });
}

for (const studied of [[], null]) {
  test('a second tab that looks on takes nothing either, ' + (studied ? 'with' : 'without') + ' the streak service', async ({ page }) => {
    const backend = await visit(page, '/physics/syllabus', { tables: almostDone(), studied });
    await expect(rating(page, '1.1 ')).toHaveValue('in_progress');
    const records = gate();
    backend.holds = request => request.frame().page() === page && request.method() === 'GET' && /user_syllabus_progress/.test(request.url()) ? records.closed : undefined;
    await rating(page, '1.1 ').selectOption('confident');
    await expect.poll(() => backend.tables.user_syllabus_progress.every(row => row.confidence_status === 'green')).toBe(true);
    const other = await page.context().newPage();
    await other.addInitScript(entry => localStorage.setItem(...entry), await page.evaluate(() => Object.entries(localStorage).find(([key]) => key.startsWith('sb-')) as [string, string]));
    await other.goto('/physics/syllabus');
    await expect(rating(other, '1.1 ')).toHaveValue('confident');
    await messages(other, 0);
    records.open();
    await expect(celebration(page)).toContainText('Physics Mastered!');
    await messages(other, 0);
  });
}

for (const [first, name] of [['this device', 'the device whose save earned it'], ['the other device', 'the other device']] as const) {
  test('two devices save, and ' + name + ' asks first', async ({ page, browser }) => {
    const backend = await visit(page, '/physics/syllabus', { tables: nine() });
    await expect(rating(page, '1.1 ')).toHaveValue('in_progress');
    const context = await browser.newContext(phone);
    const other = await context.newPage();
    await backend.attach(other);
    await other.goto(new URL('/physics/syllabus', page.url()).href);
    await expect(rating(other, '1.2 ')).toHaveValue('in_progress');
    const answers = gate();
    if (first !== 'this device') backend.holds = request => request.frame().page() === page && (request.method() === 'GET' || summary(request)) ? answers.closed : undefined;
    // The tenth confident outcome is rated here, the eleventh there.
    await rating(page, '1.1 ').selectOption('confident');
    await expect.poll(() => backend.tables.user_syllabus_progress.filter(row => row.confidence_status === 'green').length).toBe(10);
    if (first === 'this device') await expect(celebration(page)).toContainText('10 confident outcomes!');
    await rating(other, '1.2 ').selectOption('confident');
    await saved(other);
    await expect.poll(() => backend.milestones.has('outcomes:10')).toBe(true);
    await messages(other, 0);
    answers.open();
    await expect(celebration(page)).toContainText('10 confident outcomes!');
    await messages(page, 1);
    await context.close();
  });
}

/** Signs out and in again without loading the page again. */
async function signInAgain(page: Page) {
  await page.getByRole('button', { name: 'Open account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.getByLabel('Email').fill(credentials.email);
  await page.getByLabel('Password', { exact: true }).fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('signing out and in again repeats no message', async ({ page }) => {
  await visit(page, '/physics/syllabus', { tables: nine(), studied: before(6) });
  await rating(page, '1.1 ').selectOption('needs_revision');
  await expect(celebration(page)).toContainText('7-day study streak!');
  await signInAgain(page);
  await expect(counter(page)).toHaveText('7');
  await messages(page, 0);
  // What the second visit earns is news, and only that.
  await page.getByRole('link', { name: 'Physics' }).first().click();
  await page.getByRole('link', { name: 'Syllabus', exact: true }).click();
  await rating(page, '1.2 ').selectOption('confident');
  await expect(celebration(page)).toContainText('10 confident outcomes!');
  await expect(celebration(page)).not.toContainText('streak');
});

test('a save that ends after signing out is no news in the next visit', async ({ page }) => {
  const backend = await visit(page, '/physics/syllabus', { studied: before(6) });
  await expect(counter(page)).toHaveText('6');
  const answer = gate();
  backend.holds = request => request.url().endsWith('set_syllabus_progress') ? answer.closed : undefined;
  await rating(page, '1.1 ').selectOption('needs_revision');
  await expect.poll(() => backend.days.size).toBe(7);
  await signInAgain(page);
  await expect(counter(page)).toHaveText('7');
  await messages(page, 0);
  const requests = asked(backend);
  answer.open();
  // The late answer has the summary asked for again.
  await expect.poll(() => asked(backend)).toBeGreaterThan(requests);
  await messages(page, 0);
  await expect(counter(page)).toHaveText('7');
});

test('a lost answer and then a refresh still lead to the message, once', async ({ page }) => {
  const backend = await visit(page, '/physics/syllabus', { studied: before(6) });
  await expect(counter(page)).toHaveText('6');
  let lost = 0;
  // The server records the achievement both times, but nothing of it arrives.
  backend.loses = request => summary(request) && lost < 2 && !!++lost;
  await rating(page, '1.1 ').selectOption('needs_revision');
  await expect.poll(() => lost).toBe(2);
  expect(backend.milestones.has('streak:7')).toBe(true);
  await messages(page, 0);
  await comeBack(page);
  await expect(celebration(page)).toContainText('7-day study streak!');
  await expect(counter(page)).toHaveText('7');
  await comeBack(page);
  await messages(page, 1);
});

test('a save whose own answer is lost still counts, but nobody can tell whose it was', async ({ page }) => {
  const backend = await visit(page, '/physics/syllabus', { tables: nine(), studied: before(6) });
  await expect(counter(page)).toHaveText('6');
  let lost = 0;
  backend.loses = request => request.url().endsWith('set_syllabus_progress') && !lost++;
  await rating(page, '1.1 ').selectOption('confident');
  await expect(page.getByRole('alert').first()).toContainText('We couldn’t confirm this change.');
  // The records are read again and show it, with its day and its achievements.
  await expect(rating(page, '1.1 ')).toHaveValue('confident');
  await expect(counter(page)).toHaveText('7');
  expect([...backend.milestones.keys()]).toEqual(expect.arrayContaining(['outcomes:10', 'streak:7']));
  await messages(page, 0);
  // The next save doesn’t bring them up either.
  await rating(page, '1.2 ').selectOption('confident');
  await saved(page);
  await messages(page, 0);
});

test('the first look fails and work goes on: nothing is lost, and the message follows', async ({ page }) => {
  let down = true;
  const tables = physics(3);
  const backend = await visit(page, '/robots.txt', { tables });
  backend.fails = request => down && summary(request);
  await page.goto('/physics/syllabus');
  await rating(page, '1.1 ').selectOption('confident');
  await saved(page);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect.poll(() => asked(backend)).toBeGreaterThan(2);
  await messages(page, 0);
  down = false;
  await comeBack(page);
  await expect(celebration(page)).toContainText('Your first confident outcome!');
  await messages(page, 1);
  await expect(rating(page, '1.1 ')).toHaveValue('confident');
  expect(backend.tables.user_syllabus_progress.map(row => row.confidence_status)).toEqual(['green', 'amber', 'amber']);
  expect(backend.days.size).toBe(1);
});

test('a streak that ended long ago is recorded, but is no news', async ({ page }) => {
  const backend = await visit(page, '/robots.txt', { studied: before(8, 40) });
  const first = gate();
  // Nothing has been recorded for this student when the save arrives.
  backend.holds = request => summary(request) ? first.closed : undefined;
  await page.goto('/physics/syllabus');
  await rating(page, '1.1 ').selectOption('needs_revision');
  await saved(page);
  first.open();
  await expect(counter(page)).toHaveText('1');
  await messages(page, 0);
  await counter(page).click();
  await expect(page.getByRole('dialog')).toContainText('Streaks reached: 7 days');
});

for (const [which, reload] of [['the first summary', true], ['a later summary', false]] as const) {
  test(which + ' from before a save cannot stay on screen after it', async ({ page }) => {
    const backend = await visit(page, reload ? '/robots.txt' : '/physics/syllabus', { studied: before(6) });
    if (!reload) await expect(counter(page)).toHaveText('6');
    const old = gate();
    let holding = true;
    const requests = asked(backend);
    backend.holds = request => summary(request) && holding ? old.closed : undefined;
    if (reload) await page.goto('/physics/syllabus');
    // Coming back after a while asks again.
    else await comeBack(page);
    await expect.poll(() => asked(backend)).toBeGreaterThan(requests);
    await expect(rating(page, '1.1 ')).toBeEnabled();
    holding = false;
    await rating(page, '1.1 ').selectOption('needs_revision');
    await expect(counter(page)).toHaveText('7');
    old.open();
    await expect(celebration(page)).toContainText('7-day study streak!');
    await page.waitForTimeout(300);
    await expect(counter(page)).toHaveText('7');
    await expect(counter(page)).toHaveAccessibleName('Study streak: 7 days, today is done');
  });
}

test('after travelling west every place agrees on today', async ({ page }) => {
  const device = await page.context().newCDPSession(page);
  await device.send('Emulation.setTimezoneOverride', { timezoneId: 'Pacific/Kiritimati' });
  const backend = await visit(page, '/');
  await page.goto('/physics/syllabus');
  await rating(page, '1.1 ').selectOption('needs_revision');
  await expect(counter(page)).toHaveAccessibleName('Study streak: 1 day, today is done');
  await page.goto('/');
  await expect(momentum(page)).toContainText('Day one is done');
  // Exactly 24 hours back, so the date is always the one before. The app stays open.
  await device.send('Emulation.setTimezoneOverride', { timezoneId: 'Pacific/Honolulu' });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(counter(page)).toHaveAccessibleName('Study streak: 1 day');
  await expect(momentum(page)).toContainText('A little study today will keep your streak going.');
  // The last days end today. The later date is mentioned instead.
  await expect(momentum(page)).toContainText('already counts too, from another time zone.');
  await expect(momentum(page).getByRole('listitem').last()).toContainText('no study');
  await expect(momentum(page)).toContainText('0 days of the last 7 · 0 days of the last 30');
  await counter(page).click();
  await expect(page.getByRole('dialog').locator('dl')).toContainText('TodayNot yet');
  await expect(page.getByRole('dialog')).toContainText('0 study days in the last 30 days');
  await page.keyboard.press('Escape');
  // Today's work joins the later date.
  await page.goto('/physics/syllabus');
  await rating(page, '1.2 ').selectOption('confident');
  await expect(counter(page)).toHaveAccessibleName('Study streak: 2 days, today is done');
  expect(backend.days.size).toBe(2);
});

test('back in a time zone whose last answer is kept, a save counts for the date there', async ({ page }) => {
  const device = await page.context().newCDPSession(page);
  const move = async (timezoneId: string) => {
    await device.send('Emulation.setTimezoneOverride', { timezoneId });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  };
  await device.send('Emulation.setTimezoneOverride', { timezoneId: 'Pacific/Honolulu' });
  const backend = await visit(page, '/physics/syllabus');
  await expect(counter(page)).toHaveText('0');
  const requests = asked(backend);
  await move('Pacific/Kiritimati');
  await expect.poll(() => asked(backend)).toBe(requests + 1);
  await move('Pacific/Honolulu');
  await rating(page, '1.1 ').selectOption('needs_revision');
  await expect(counter(page)).toHaveAccessibleName('Study streak: 1 day, today is done');
  expect([...backend.days.keys()]).toEqual([new Date(Date.now() - 10 * 3_600_000).toISOString().slice(0, 10)]);
});

test('an existing student gets no burst of old achievements', async ({ page }) => {
  const backend = await visit(page, '/');
  await expect.poll(() => backend.milestones.has('papers:1')).toBe(true);
  await messages(page, 0);
  expect(asked(backend)).toBe(1);
});

test('without the database change the app works as before', async ({ page }) => {
  await visit(page, '/physics/syllabus', { tables: almostDone(), studied: null });
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some(key => key.includes('achievements')))).toBe(true);
  await messages(page, 0);
  await expect(counter(page)).toHaveCount(0);
  await rating(page, '1.1 ').selectOption('confident');
  await expect(celebration(page)).toContainText('Physics Mastered!');
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByRole('heading', { name: 'Recent papers' })).toBeVisible();
  await expect(momentum(page)).toHaveCount(0);
});

test('a failing streak service disturbs nothing, and recovers', async ({ page }) => {
  let down = true;
  const backend = await visit(page, '/robots.txt', { studied: before(3) });
  backend.fails = request => down && summary(request);
  await page.goto('/physics/syllabus');
  await rating(page, '1.1 ').selectOption('needs_revision');
  await saved(page);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(counter(page)).toHaveCount(0);
  down = false;
  await rating(page, '1.2 ').selectOption('needs_revision');
  await expect(counter(page)).toHaveText('4');
});

test('a slow streak service does not hold up the workspace', async ({ page }) => {
  const backend = await visit(page, '/robots.txt', { studied: before(3) });
  await page.context().route(/study_summary/, async route => { await new Promise(done => setTimeout(done, 3000)); await route.fallback(); });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Recent papers' })).toBeVisible();
  await expect(counter(page)).toHaveCount(0);
  await expect(counter(page)).toHaveText('3');
  expect(asked(backend)).toBe(1);
});

test('the day of the device’s time zone decides', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ timezoneId: 'Pacific/Kiritimati', baseURL });
  const page = await context.newPage();
  const backend = await visit(page, '/physics/syllabus');
  await rating(page, '1.1 ').selectOption('needs_revision');
  await expect(counter(page)).toHaveText('1');
  expect([...backend.days.keys()]).toEqual([new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10)]);
  await context.close();
});

for (const width of [320, 355, 360, 390, 768, 1280]) {
  test('the header holds a long streak at ' + width + ' pixels', async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await visit(page, '/', { studied: before(364) });
    await expect(counter(page)).toHaveText('364');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    // The counter stays in the first row, beside the name of the app and the account menu.
    const middle = (selector: string) => page.locator(selector).first().evaluate(item => { const box = item.getBoundingClientRect(); return box.top + box.height / 2; });
    const apart = async () => Math.abs(await middle('header a[href="/"]') - await middle('header button[aria-label^="Study streak"]'));
    expect(await apart()).toBeLessThan(6);
    // Fonts differ between devices. Wider letters must not push it to another row either.
    const wider = await page.addStyleTag({ content: 'header { letter-spacing: 0.08em }' });
    expect(await apart()).toBeLessThan(6);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await wider.evaluate(style => (style as HTMLElement).remove());
    await counter(page).click();
    const box = await page.getByRole('dialog').boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test('the card and counter are accessible in the ' + scheme + ' theme', async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await visit(page, '/', { studied: [0, ...before(5), 9] });
    await expect(momentum(page)).toContainText('6-day streak');
    expect((await new AxeBuilder({ page }).include('header').include('section[aria-labelledby=momentum]').analyze()).violations).toEqual([]);
  });
}
