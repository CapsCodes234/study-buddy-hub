import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { returningStudent, subjectRow, syllabus, uid, type Backend } from './backend';
import { expect, phone, test, visit } from './test';

const celebration = (page: Page) => page.locator('[data-sonner-toast].celebration');
const rating = (page: Page, outcome: string) => page.getByLabel('Confidence for Outcome ' + outcome, { exact: false });
const day = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
};
const ledger = (page: Page) => page.evaluate(() => Object.entries(localStorage)
  .filter(([key]) => key.startsWith('study-buddy-hub:achievements:')).map(([key, value]) => ({ key, value: JSON.parse(value) })));

/** Two chapters: Kinematics lacks one confident outcome, Waves has none. Eight outcomes are confident already. */
function student(deadline?: number) {
  const subject = subjectRow('9702', 1);
  const tables = syllabus(subject.id, [{ title: 'Kinematics', outcomes: 5 }, { title: 'Waves', outcomes: 2 }, { title: 'Optics', outcomes: 4 }]);
  const chapters = tables.custom_syllabus_nodes.filter(row => row.node_type === 'topic');
  const outcomes = tables.custom_syllabus_nodes.filter(row => row.node_type === 'learning_outcome');
  const template = tables.user_syllabus_progress[0];
  tables.user_syllabus_progress = outcomes.map((row, i) => ({ ...template, id: uid('310', i), custom_syllabus_node_id: row.id,
    confidence_status: i === 0 || row.parent_id === chapters[1].id ? 'amber' : 'green' }));
  return { ...returningStudent(), ...tables, user_subjects: [subject], syllabus_notes: [], calendar_events: [], paper_attempts: [], custom_components: [],
    chapter_deadlines: deadline === undefined ? [] : [{ ...template, id: uid('330'), custom_syllabus_node_id: chapters[0].id, title_override: 'Kinematics',
      due_at: day(deadline) + 'T12:00:00.000Z', status: 'planned', reminder_enabled: true }] };
}
const saved = (backend: Backend, table: string) => backend.calls.filter(call => call.method === 'POST' && call.path.endsWith(table)).length;

test('a chapter is celebrated once, after the save, and not again after a reload', async ({ page }) => {
  const backend = await visit(page, '/physics/syllabus', { tables: student() });
  await expect(rating(page, '1.1 ')).toHaveValue('in_progress');
  await expect.poll(async () => (await ledger(page)).length).toBe(1);
  await expect(celebration(page)).toHaveCount(0);

  let answer: () => void;
  backend.gate = new Promise(done => { answer = done; });
  await rating(page, '1.1 ').selectOption('confident');
  await expect(page.getByText('Saving…')).toBeVisible();
  await expect(celebration(page)).toHaveCount(0);
  answer();
  await expect(celebration(page)).toContainText('Kinematics');
  // Announced politely, without taking the focus.
  await expect(page.locator('section[aria-live=polite]', { has: celebration(page) })).toHaveCount(1);
  await expect(page.locator('[data-sonner-toast]:focus-within')).toHaveCount(0);
  // It stays while the student moves on.
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByRole('heading', { name: 'Recent papers' })).toBeVisible();
  await expect(celebration(page)).toHaveCount(1);

  await page.goto('/physics/syllabus');
  await rating(page, '1.1 ').selectOption('needs_revision');
  await expect(page.getByText('Saving…')).toHaveCount(0);
  await rating(page, '1.1 ').selectOption('confident');
  await expect.poll(() => saved(backend, 'set_syllabus_progress')).toBe(3);
  await expect(page.getByText('Saving…')).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(celebration(page)).toHaveCount(0);
});

for (const [when, offset, text] of [['before', 3, 'You finished Kinematics ahead of schedule!'], ['on', 0, 'You completed Kinematics on time!'],
  ['after', -2, 'You did it! Kinematics is complete.']] as const) {
  test('a chapter finished ' + when + ' its deadline', async ({ page }) => {
    const backend = await visit(page, '/physics/syllabus', { tables: student(offset) });
    await rating(page, '1.1 ').selectOption('confident');
    await expect(celebration(page)).toContainText(text);
    // The deadline itself is the student's to tick off.
    expect(backend.tables.chapter_deadlines[0]).toMatchObject({ status: 'planned', version: 1 });
    expect(backend.calls.filter(call => call.path.includes('deadline') && call.method !== 'GET')).toEqual([]);
  });
}

test('a failed rating is not celebrated', async ({ page }) => {
  const backend = await visit(page, '/physics/syllabus', { tables: student() });
  backend.fails = request => request.url().endsWith('/set_syllabus_progress');
  await rating(page, '1.1 ').selectOption('confident');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(celebration(page)).toHaveCount(0);
  backend.fails = () => false;
  await rating(page, '1.1 ').selectOption('confident');
  await expect(celebration(page)).toContainText('Kinematics');
});

test('several achievements share one message', async ({ page }) => {
  const tables = student();
  // Only 1.1 is left, and nine others are confident.
  tables.user_syllabus_progress.slice(1).forEach(row => { row.confidence_status = 'green'; });
  await visit(page, '/physics/syllabus', { tables });
  await rating(page, '1.1 ').selectOption('confident');
  await expect(celebration(page)).toHaveCount(1);
  await expect(celebration(page)).toContainText('Physics Mastered!');
  await expect(celebration(page)).toContainText('Also: Kinematics completed');
});

test('marked papers count, planned papers and corrections do not', async ({ page }) => {
  const backend = await visit(page, '/physics/papers', { tables: student() });
  const dialog = page.getByRole('dialog');
  const log = async (score: string) => {
    await page.getByRole('button', { name: 'Log a paper' }).click();
    await dialog.getByLabel('Paper name').fill('Paper 2');
    await dialog.getByLabel('Maximum marks').fill('60');
    if (score) await dialog.getByLabel('Mark scored').fill(score);
    await dialog.getByRole('button', { name: score ? 'Save attempt' : 'Save plan' }).click();
    await expect(dialog).toHaveCount(0);
  };
  await log('');
  await expect(page.getByRole('heading', { name: 'Unmarked papers' })).toBeVisible();
  await expect(celebration(page)).toHaveCount(0);
  // Marking the planned paper is the first one.
  await page.getByRole('button', { name: 'Review plan' }).click();
  await dialog.getByLabel('Mark scored').fill('41');
  await dialog.getByRole('button', { name: 'Save attempt' }).click();
  await expect(celebration(page)).toContainText('First past paper marked!');
  await celebration(page).getByRole('button', { name: 'Close toast' }).click();
  await expect(celebration(page)).toHaveCount(0);

  await page.getByRole('button', { name: 'Edit attempt' }).click();
  await dialog.getByLabel('Mark scored').fill('43');
  await dialog.getByRole('button', { name: 'Save attempt' }).click();
  await expect(page.getByText('43/60')).toBeVisible();
  for (let i = 0; i < 3; i++) await log('50');
  await page.waitForTimeout(500);
  await expect(celebration(page)).toHaveCount(0);
  await log('50');
  await expect(celebration(page)).toContainText('5 past papers marked!');
  expect(backend.tables.paper_attempts).toHaveLength(5);
});

test('a student who already has achievements sees none of them again', async ({ page }) => {
  await visit(page, '/');
  await expect(page.getByRole('heading', { name: 'Recent papers' })).toBeVisible();
  await expect.poll(async () => (await ledger(page))[0]?.value.codes).toEqual(expect.arrayContaining(['outcomes:50', 'papers:1']));
  await expect(celebration(page)).toHaveCount(0);
  // Only counts and record IDs are kept in the browser.
  expect(JSON.stringify(await ledger(page))).not.toMatch(/Quadratics|Mathematics|student@|Sample/);
});

test('a load that fails is not taken for an empty history', async ({ page }) => {
  const backend = await visit(page, '/login', { signedIn: true, tables: student() });
  await expect.poll(async () => (await ledger(page)).length).toBe(1);
  await page.evaluate(() => Object.keys(localStorage).filter(key => key.includes(':achievements:')).forEach(key => localStorage.removeItem(key)));
  backend.fails = request => request.url().includes('user_syllabus_progress');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'We couldn’t open your workspace' })).toBeVisible();
  expect(await ledger(page)).toEqual([]);
  backend.fails = () => false;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect.poll(async () => (await ledger(page))[0]?.value.codes).toContain('outcomes:1');
  await expect(celebration(page)).toHaveCount(0);
});

for (const colorScheme of ['light', 'dark'] as const) test.describe('on a phone, ' + colorScheme, () => {
  test.use(phone);
  test('the message is accessible, compact and clear of the header and the update notice', async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const tables = student();
    tables.user_syllabus_progress.slice(1).forEach(row => { row.confidence_status = 'green'; });
    tables.custom_syllabus_nodes[0].title = 'Kinematics of particles moving in two dimensions with constant acceleration';
    await visit(page, '/physics/syllabus', { tables });
    // Stands in for the notice that src/appUpdates.ts adds when a new version is ready.
    await page.evaluate(() => {
      const notice = document.createElement('aside');
      notice.className = 'fixed inset-x-3 bottom-3 z-40 mx-auto max-w-md rounded-xl border bg-card p-4 text-sm text-card-foreground shadow-lg';
      notice.setAttribute('aria-label', 'Application update');
      notice.innerHTML = '<p role="status">A new version is available. Save your work before reloading this tab.</p>' +
        '<button class="mt-2 min-h-10 rounded-md bg-primary px-3 font-medium text-primary-foreground">Update now</button><button class="min-h-10 px-3 font-medium">Later</button>';
      document.body.append(notice);
    });
    await rating(page, '1.1 ').selectOption('confident');
    await expect(celebration(page)).toContainText('Physics Mastered!');
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 700 });
      await page.waitForTimeout(100);
      const toast = await celebration(page).boundingBox();
      const notice = await page.getByLabel('Application update').boundingBox();
      const header = await page.locator('header').boundingBox();
      expect.soft(toast.height, 'height at ' + width).toBeLessThan(150);
      expect.soft(toast.x, 'left edge at ' + width).toBeGreaterThanOrEqual(0);
      expect.soft(toast.x + toast.width, 'right edge at ' + width).toBeLessThanOrEqual(width);
      expect.soft(toast.y + toast.height, 'above the update notice at ' + width).toBeLessThanOrEqual(notice.y);
      expect.soft(toast.y, 'below the header at ' + width).toBeGreaterThan(header.y + header.height);
    }
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map(item => item.id + ' · ' + item.nodes[0].target.join(' '))).toEqual([]);
  });
});
