import AxeBuilder from '@axe-core/playwright';
import type { Page, Request } from '@playwright/test';
import { returningStudent, subjectRow, syllabus, uid, type Backend } from './backend';
import { expect, phone, test, visit } from './test';

const counter = (page: Page) => page.getByRole('button', { name: /^Study streak/ });
const momentum = (page: Page) => page.getByRole('region', { name: 'Study momentum' });
const celebration = (page: Page) => page.locator('[data-sonner-toast].celebration');
const rating = (page: Page, outcome: string) => page.getByLabel('Confidence for Outcome ' + outcome, { exact: false });
const asked = (backend: Backend, name = 'study_summary') => backend.calls.filter(call => call.method === 'POST' && call.path.endsWith(name)).length;
const before = (days: number, from = 1) => Array.from({ length: days }, (_, i) => i + from);

/** One subject whose only chapter lacks one confident outcome. */
function almostDone() {
  const subject = subjectRow('9702', 1);
  const tables = syllabus(subject.id, [{ title: 'Kinematics', outcomes: 3 }]);
  const template = tables.user_syllabus_progress[0];
  tables.user_syllabus_progress = tables.custom_syllabus_nodes.filter(row => row.node_type === 'learning_outcome').map((row, i) =>
    ({ ...template, id: uid('310', i), custom_syllabus_node_id: row.id, confidence_status: i ? 'green' : 'amber' }));
  return { ...returningStudent(), ...tables, user_subjects: [subject], syllabus_notes: [], chapter_deadlines: [], paper_attempts: [], custom_components: [] };
}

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
  await expect(page.getByText('Saving…')).toHaveCount(0);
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
    const backend = await visit(page, '/physics/syllabus', { studied: before(goal - 1) });
    await expect(counter(page)).toHaveText(String(goal - 1));
    // Shorter ones were reached before.
    for (const less of [7, 14, 30, 60].filter(item => item < goal)) backend.milestones.set('streak:' + less, 'taken');
    await rating(page, '1.1 ').selectOption('needs_revision');
    await expect(celebration(page)).toHaveCount(1);
    await expect(celebration(page)).toContainText(goal + '-day study streak!');
    await expect(counter(page)).toHaveText(String(goal));
    await page.reload();
    await expect(counter(page)).toHaveText(String(goal));
    await page.waitForTimeout(500);
    await expect(celebration(page)).toHaveCount(0);
  });
}

test('one message for a chapter, a subject and a streak from the same save', async ({ page }) => {
  await visit(page, '/physics/syllabus', { tables: almostDone(), studied: before(6) });
  await expect(counter(page)).toHaveText('6');
  await rating(page, '1.1 ').selectOption('confident');
  await expect(celebration(page)).toContainText('Physics Mastered!');
  await expect(celebration(page)).toContainText('a 7-day streak');
  await page.waitForTimeout(500);
  await expect(celebration(page)).toHaveCount(1);
});

test('another device shows the streak, without a second celebration', async ({ page, browser }) => {
  const backend = await visit(page, '/physics/syllabus', { tables: almostDone(), studied: before(6) });
  await expect.poll(() => backend.milestones.has('start')).toBe(true);
  await rating(page, '1.1 ').selectOption('confident');
  await expect(celebration(page)).toHaveCount(1);
  const context = await browser.newContext(phone);
  const tablet = await context.newPage();
  await backend.attach(tablet);
  await tablet.goto(new URL('/physics/syllabus', page.url()).href);
  await expect(counter(tablet)).toHaveText('7');
  // Reaching the same achievements again on the other device isn't news either.
  await rating(tablet, '1.1 ').selectOption('needs_revision');
  await expect(tablet.getByText('Saving…')).toHaveCount(0);
  await rating(tablet, '1.1 ').selectOption('confident');
  await expect(tablet.getByText('Saving…')).toHaveCount(0);
  await tablet.waitForTimeout(500);
  await expect(celebration(tablet)).toHaveCount(0);
  await context.close();
});

const summary = (request: Request) => request.url().endsWith('study_summary');
/** Something that can be let go later. */
const gate = () => { let open: () => void; return { closed: new Promise<void>(done => { open = done; }), open: () => open() }; };

for (const [when, held] of [['while the streak service has not answered yet', true], ['right after the first answer', false]] as const) {
  test('the first achievement is celebrated ' + when, async ({ page }) => {
    const backend = await visit(page, '/robots.txt', { tables: almostDone() });
    const first = gate();
    if (held) backend.holds = request => summary(request) ? first.closed : undefined;
    await page.goto('/physics/syllabus');
    await rating(page, '1.1 ').selectOption('confident');
    await expect(page.getByText('Saving…')).toHaveCount(0);
    if (held) await expect(celebration(page)).toHaveCount(0);
    first.open();
    await expect(celebration(page)).toContainText('Physics Mastered!');
    // The outcomes that were confident before are history.
    await expect(celebration(page)).not.toContainText('first confident');
    expect(backend.milestones.get('outcomes:1')).toBe('taken');
    await page.waitForTimeout(500);
    await expect(celebration(page)).toHaveCount(1);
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
    if (!late) await expect(celebration(page)).toHaveCount(1);
    await tablet.goto(new URL('/physics/syllabus', page.url()).href);
    await expect(counter(tablet)).toHaveText('7');
    await expect.poll(() => backend.milestones.has('chapter:' + backend.tables.custom_syllabus_nodes.find(row => row.node_type === 'topic').id)).toBe(true);
    await tablet.waitForTimeout(500);
    if (late) await expect(celebration(page)).toHaveCount(0);
    records.open();
    await expect(celebration(page)).toContainText('Physics Mastered!');
    await expect(celebration(page)).toContainText('a 7-day streak');
    await page.waitForTimeout(300);
    await expect(celebration(page)).toHaveCount(1);
    await expect(celebration(tablet)).toHaveCount(0);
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
    await other.waitForTimeout(500);
    records.open();
    await expect(celebration(page)).toContainText('Physics Mastered!');
    await expect(celebration(other)).toHaveCount(0);
  });
}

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
    else await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 400_000; window.dispatchEvent(new Event('visibilitychange')); });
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
  await expect(momentum(page).getByRole('listitem').last()).toContainText('studied');
  await counter(page).click();
  await expect(page.getByRole('dialog').locator('dl')).toContainText('TodayNot yet');
  await page.keyboard.press('Escape');
  // Today's work joins the later date.
  await page.goto('/physics/syllabus');
  await rating(page, '1.2 ').selectOption('confident');
  await expect(counter(page)).toHaveAccessibleName('Study streak: 2 days, today is done');
  expect(backend.days.size).toBe(2);
});

test('an existing student gets no burst of old achievements', async ({ page }) => {
  const backend = await visit(page, '/');
  await expect.poll(() => backend.milestones.has('papers:1')).toBe(true);
  await page.waitForTimeout(500);
  await expect(celebration(page)).toHaveCount(0);
  expect(asked(backend, 'take_milestones')).toBe(1);
});

test('without the database change the app works as before', async ({ page }) => {
  await visit(page, '/physics/syllabus', { tables: almostDone(), studied: null });
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some(key => key.includes('achievements')))).toBe(true);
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
  backend.fails = request => down && /study_summary|take_milestones/.test(request.url());
  await page.goto('/physics/syllabus');
  await rating(page, '1.1 ').selectOption('needs_revision');
  await expect(page.getByText('Saving…')).toHaveCount(0);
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
  expect([...backend.days]).toEqual([new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10)]);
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
