import { expect, test, type Locator, type Page } from '@playwright/test';
import { api, testAccounts } from './accounts';

// Everyday study with a real sign-in and the real database, where versions and permissions decide whether an
// undo or a second save succeeds. The tests in smoke/ cover the same screens in more detail with made-up records.

const button = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true });
const scrollTop = (p: Page) => p.evaluate(() => Math.round(window.scrollY));
const day = (offset: number) => new Date(Date.now() + offset * 864e5).toLocaleDateString('en-CA');

type Account = { email: string; password: string };

async function signIn(p: Page, { email, password }: Account) {
  await p.locator('#email').fill(email);
  await p.locator('#password').fill(password);
  await p.locator('button[type=submit]').click();
}

async function begin(p: Page, account: Account) {
  await p.goto('/login');
  await signIn(p, account);
  await button(p, 'Get started').click();
  for (const name of ['Mathematics', 'Physics']) await p.getByLabel(name, { exact: true }).check();
  await button(p, 'Confirm selection').click();
  await expect(p.getByRole('link', { name: 'Open syllabus' }).first()).toBeVisible();
}

/** The element has focus and starts just below the sticky header, not under it. */
async function expectBelowHeader(target: Locator) {
  await expect(target).toBeFocused();
  const gap = await target.evaluate(element =>
    Math.round(element.getBoundingClientRect().top - document.querySelector('header').getBoundingClientRect().bottom));
  expect(gap).toBeGreaterThanOrEqual(8);
  expect(gap).toBeLessThanOrEqual(40);
}

/** Drops a file on the open import window and says whether the app handled it. */
const drop = (dialog: Locator, csv: string) => dialog.evaluate((element, text) => {
  const data = new DataTransfer();
  data.items.add(new File([text], 'dropped.csv', { type: 'text/csv' }));
  const event = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data });
  element.dispatchEvent(event);
  return event.defaultPrevented;
}, csv);

const errors: string[] = [];
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on('pageerror', error => errors.push(error.name));
});

test('password visibility, account menu and a changed password', async ({ page: p }) => {
  const qa = testAccounts();
  try {
    const account = await qa.create();
    const password = p.locator('#password');
    const refused = p.getByRole('alert').filter({ hasText: 'Check your email and password' });
    await p.goto('/login');
    await p.locator('#email').fill(account.email);
    await password.fill('not the password');
    await button(p, 'Show password').click();
    await expect(password).toHaveAttribute('type', 'text');
    await expect(password).toBeFocused();
    await p.keyboard.press('Enter');
    await expect(refused).toBeVisible();
    await expect(password).toHaveAttribute('type', 'password');
    await expect(password).toHaveValue('not the password');
    await begin(p, account);

    const trigger = button(p, 'Open account menu');
    const menu = p.getByRole('menu');
    const settings = p.getByRole('menuitem', { name: 'Settings' });
    const signOut = p.getByRole('menuitem', { name: 'Sign out' });
    const ring = (item: Locator) => item.evaluate(async element => {
      // The ring fades in and out. Look at it once nothing is changing any more.
      await Promise.allSettled(element.getAnimations().map(animation => animation.finished));
      const { outlineStyle, outlineColor, boxShadow } = getComputedStyle(element);
      return outlineStyle !== 'none' && outlineColor !== 'rgba(0, 0, 0, 0)' || /[1-9]\d*px/.test(boxShadow);
    });
    for (const width of [320, 390, 820, 1280]) {
      await p.setViewportSize({ width, height: 800 });
      await trigger.click();
      await expect(menu).toContainText(account.email);
      const box = await menu.boundingBox();
      expect(box.x, 'left edge at ' + width).toBeGreaterThanOrEqual(8);
      expect(box.x + box.width, 'right edge at ' + width).toBeLessThanOrEqual(width - 8);
      await signOut.hover();
      await settings.hover();
      expect(await ring(settings), 'ring under a pointer').toBe(false);
      await p.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
    await p.keyboard.press('Enter');
    await expect(settings).toBeFocused();
    expect(await ring(settings), 'ring for the keyboard').toBe(true);
    await p.keyboard.press('Enter');

    await p.getByRole('link', { name: 'Change password' }).click();
    const changed = { email: account.email, password: account.password + '-new' };
    const next = p.locator('#new-password');
    await next.fill(changed.password);
    await button(p, 'Show password').click();
    await expect(next).toHaveAttribute('type', 'text');
    await expect(next).toHaveValue(changed.password);
    await button(p, 'Update password').click();
    await button(p, 'Continue to dashboard').click();
    const ended = p.waitForResponse(r => r.url().startsWith(api + '/auth/v1/logout') && r.request().method() === 'POST');
    await trigger.click();
    await signOut.click();
    expect((await ended).ok()).toBe(true);
    await signIn(p, account);
    await expect(refused).toBeVisible();
    await signIn(p, changed);
    await expect(p.getByRole('link', { name: 'Open syllabus' }).first()).toBeVisible();
    expect(errors).toEqual([]);
    console.log('Verified password visibility, the account menu and a changed password');
  } finally {
    await qa.cleanup();
  }
});

test('a long syllabus: import, chapters, search, ratings and forms', async ({ page: p }) => {
  const qa = testAccounts();
  const topics = ['Quadratics', 'Functions', 'Coordinate geometry', 'Circular measure', 'Trigonometry', 'Series', 'Differentiation',
    'Integration', 'Vectors', 'Kinematics', 'Momentum', 'Probability', 'Permutations', 'Normal distribution', 'Sampling', 'Hypothesis tests'];
  const total = topics.length * 12;
  const dialog = p.getByRole('dialog');
  const jump = p.getByLabel('Jump to topic');
  const search = p.getByLabel('Search syllabus');
  const opened = p.locator('main h3 button[aria-expanded=true]');
  const saved = () => expect(p.getByText('Saving…')).toHaveCount(0);
  try {
    await begin(p, await qa.create());
    await p.goto('/math/syllabus');
    await button(p, 'Import CSV or PDF').click();
    expect(await drop(dialog, 'Topic,Outcome\n' + topics.flatMap(topic =>
      Array.from({ length: 12 }, (_, i) => topic + ',' + topic + ' outcome ' + (i + 1))).join('\n'))).toBe(true);
    await expect(dialog.getByText(total + ' new · 0 duplicates skipped')).toBeVisible();
    await button(dialog, 'Import rows').click();
    await expect(dialog).toHaveCount(0);
    await expect(p.getByText(total + ' outcomes in 16 topics')).toBeVisible();

    for (const [width, height] of [[1280, 800], [820, 1180], [390, 844]]) {
      await p.setViewportSize({ width, height });
      for (const topic of ['Functions', 'Sampling', 'Coordinate geometry', 'Vectors']) {
        await jump.selectOption({ index: topics.indexOf(topic) + 1 });
        await expect(opened).toContainText(topic);
        await expect(opened).toHaveCount(1);
        await expectBelowHeader(opened);
      }
      await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await button(p, 'Go to the open topic').click();
      await expectBelowHeader(opened);
    }

    // Still on a phone: leave from the middle of the page and come back to the same place.
    const leave = p.getByRole('link', { name: 'Plan revision' }).nth(4);
    await leave.scrollIntoViewIfNeeded();
    const position = await scrollTop(p);
    expect(position).toBeGreaterThan(400);
    await leave.click();
    await expect(dialog.getByLabel('Task title')).toBeFocused();
    await p.goBack();
    await expect(leave).toBeVisible();
    await expect.poll(() => scrollTop(p)).toBe(position);

    await p.goto('/');
    await p.locator('main a[href*="highlight="]').first().click();
    await expect(p.locator('main li:focus')).toBeInViewport();
    await search.pressSequentially('vectors outcome 7', { delay: 30 });
    await expect(search).toHaveValue('vectors outcome 7');
    await expect(p.getByText('1 of ' + total + ' outcomes in 1 topic')).toBeVisible();

    const rating = p.getByLabel('Confidence for Vectors outcome 7', { exact: true });
    await rating.focus();
    for (const state of ['in_progress', 'needs_revision', 'confident']) {
      await p.keyboard.press('ArrowDown');
      // Long before a slow connection could answer.
      await expect(rating).toHaveValue(state, { timeout: 2000 });
      await expect(rating).toBeFocused();
    }
    await saved();
    await button(p, 'Add note').click();
    const note = dialog.getByLabel('Your notes');
    await note.fill('Draw the triangle first');
    await p.keyboard.press('Escape');
    await expect(dialog.getByRole('heading', { name: 'Discard your changes?' })).toBeVisible();
    await expect(button(dialog, 'Keep editing')).toBeFocused();
    await p.keyboard.press('Enter');
    await expect(note).toHaveValue('Draw the triangle first');
    await button(dialog, 'Save note').click();
    await expect(dialog).toHaveCount(0);
    await button(p, 'Clear filters').click();
    await expect(p.getByText(total + ' outcomes in 16 topics')).toBeVisible();

    await button(p, 'Add outcome').first().click();
    await dialog.getByLabel('Chapter').fill('Extra practice');
    for (const [i, text] of ['Past paper question 3', 'Past paper question 4'].entries()) {
      await dialog.getByLabel('Learning outcome').fill(text);
      await button(dialog, 'Save and add another').click();
      await expect(dialog.getByRole('status')).toContainText(i + 1 + ' added');
      await expect(dialog.getByLabel('Learning outcome')).toBeFocused();
      await expect(dialog.getByLabel('Chapter')).toHaveValue('Extra practice');
    }
    await button(dialog, 'Done').click();

    await p.reload();
    await expect(p.getByText(total + 2 + ' outcomes in 17 topics')).toBeVisible();
    await search.fill('vectors outcome 7');
    await expect(rating).toHaveValue('confident');
    await expect(p.getByText('Draw the triangle first')).toBeVisible();
    await search.fill('extra practice');
    await expect(p.getByText('2 of ' + (total + 2) + ' outcomes in 1 topic')).toBeVisible();
    await button(p, 'Set deadline').click();
    await dialog.getByLabel('Due date').fill(day(7));
    await button(dialog, 'Save changes').click();
    await expect(dialog).toHaveCount(0);

    await p.goto('/exams');
    await button(p, 'Edit deadline').click();
    await dialog.getByLabel('Chapter completed').check();
    await button(dialog, 'Save changes').click();
    await expect(p.getByText('All chapter deadlines are completed.')).toBeVisible();
    await p.reload();
    await p.getByText('Completed (1)').click();
    await expect(button(p, 'Edit deadline')).toBeVisible();
    expect(errors).toEqual([]);
    console.log('Verified a dropped file, chapters at three sizes, Back, search, ratings, notes, several outcomes and a finished deadline');
  } finally {
    await qa.cleanup();
  }
});

test('finished tasks and archived subjects can be brought back', async ({ page: p }) => {
  const qa = testAccounts();
  const dialog = p.getByRole('dialog');
  try {
    await begin(p, await qa.create());
    for (const [title, date, time] of [['Late practice', day(-1), ''], ['Timed practice', day(1), '16:30']]) {
      await p.goto('/exams?new=task');
      await expect(dialog.getByLabel('Task title')).toBeFocused();
      await p.keyboard.type(title);
      await dialog.getByLabel('Date', { exact: true }).fill(date);
      await dialog.getByLabel('Start time').fill(time);
      await button(dialog, 'Save task').click();
      await expect(dialog).toHaveCount(0);
    }
    const task = p.getByRole('checkbox', { name: 'Complete Late practice' });
    await button(p, '1 overdue Review').click();
    await task.click();
    await expect(p.getByText('Task completed')).toBeVisible();
    await expect(task).toHaveCount(0);
    await button(p, 'Undo').click();
    await expect(task).not.toBeChecked();
    await expect(p.getByText('Task reopened')).toBeVisible();
    await p.reload();
    await button(p, '1 overdue Review').click();
    await task.click();
    await expect(task).toHaveCount(0);
    await expect(p.getByText('Task completed')).toBeVisible();
    await p.reload();
    await expect(p.getByText('Timed practice', { exact: true })).toBeVisible();
    await expect(p.getByRole('button', { name: /overdue/ })).toHaveCount(0);
    await p.getByLabel('Planner view').selectOption('done');
    await expect(p.getByRole('checkbox', { name: 'Reopen Late practice' })).toBeChecked();
    await p.goto('/');
    await expect(p.locator('main a').filter({ hasText: 'Timed practice' })).toContainText('· 16:30');

    await p.goto('/settings');
    await p.getByRole('combobox', { name: 'Theme', exact: true }).selectOption('dark');
    await p.goto('/physics/syllabus');
    await button(p, 'Add outcome').first().click();
    await dialog.getByLabel('Chapter').fill('Waves');
    await dialog.getByLabel('Learning outcome').fill('Explain interference');
    await button(dialog, 'Add outcome').click();
    await expect(dialog).toHaveCount(0);

    await p.goto('/subjects');
    await p.getByRole('link', { name: 'Manage subjects' }).click();
    // With two subjects the page is too short to scroll this heading all the way up.
    await expect(p.locator('#manage')).toBeFocused();
    await expect(p.getByRole('heading', { name: 'Active subjects' })).toBeInViewport({ ratio: 1 });
    const archive = button(p, 'Archive Physics');
    const restore = button(p, 'Restore Physics');
    await archive.click();
    await expect(p.getByText('Physics archived')).toBeVisible();
    await expect(p.locator('[data-sonner-toaster]')).toHaveAttribute('data-theme', 'dark');
    await expect(archive).toHaveCount(0);
    await button(p, 'Undo').click();
    await expect(archive).toBeVisible();
    await expect(restore).toHaveCount(0);
    await archive.click();
    await expect(restore).toBeVisible();
    await p.reload();
    await restore.click();
    await expect(archive).toBeVisible();
    await p.goto('/physics/syllabus');
    await expect(p.getByText('Explain interference', { exact: true })).toBeVisible();
    expect(errors).toEqual([]);
    console.log('Verified undo for tasks and subjects, the overdue notice, 24-hour times and messages in the dark theme');
  } finally {
    await qa.cleanup();
  }
});
