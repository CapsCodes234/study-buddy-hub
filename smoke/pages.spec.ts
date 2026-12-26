import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test, visit } from './test';

const guest = { landing: '/', 'sign in': '/login', 'create account': '/signup', 'reset password': '/reset-password' };
const student = {
  dashboard: '/', subjects: '/subjects', progress: '/analytics', planner: '/exams', settings: '/settings',
  overview: '/math', syllabus: '/math/syllabus', notes: '/math/notes', papers: '/math/papers', 'new password': '/reset-password',
};
const widths = [320, 390, 600, 768, 1024, 1280];

async function check(page: Page, name: string) {
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.locator('main [role=status].motion-safe\\:animate-pulse')).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect.soft(violations.map(item => item.id + ' · ' + item.nodes[0].target.join(' ')), name).toEqual([]);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    // Names what sticks out, so a failure can be understood without repeating it.
    const wide = await page.evaluate(() => [...document.querySelectorAll('html, main, header')]
      .filter(area => area.scrollWidth - area.clientWidth > 1)
      .map(area => area.tagName + ' by ' + (area.scrollWidth - area.clientWidth) + 'px: ' + [...area.querySelectorAll('*')]
        .filter(item => item.getBoundingClientRect().right > area.getBoundingClientRect().right + 1)
        .slice(0, 3).map(item => item.outerHTML.slice(0, 160)).join(' ')));
    expect.soft(wide, name + ' is wider than a ' + width + 'px screen').toEqual([]);
  }
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(colorScheme, () => {
    for (const [name, path] of Object.entries(guest)) test(name + ' is accessible and fits every width', async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await visit(page, path, { signedIn: false });
      await check(page, name);
    });
    for (const [name, path] of Object.entries(student)) test(name + ' page is accessible and fits every width', async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await visit(page, path);
      await check(page, name);
    });
  });
}

test('with reduced motion, changes apply at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Reads a value in the same moment it changes. A transition, however short, would still show the old one.
  const change = () => page.evaluate(() => {
    const heading = document.querySelector('h1');
    void getComputedStyle(heading).paddingTop;
    heading.style.paddingTop = '99px';
    return getComputedStyle(heading).paddingTop;
  });
  await visit(page, '/', { signedIn: false });
  await expect(page.locator('h1')).toBeVisible();
  expect(await change(), 'landing page').toBe('99px');
  await visit(page, '/exams');
  await expect(page.locator('h1')).toBeVisible();
  expect(await change(), 'planner').toBe('99px');
  // The app has its own switch for devices without that setting.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await visit(page, '/settings');
  await page.getByLabel(/reduce motion/i).click();
  await expect(page.locator('html')).toHaveClass(/reduce-motion/);
  expect(await change(), 'setting in the app').toBe('99px');
});

test('a new student goes from welcome to a first outcome', async ({ page }) => {
  const backend = await visit(page, '/', { tables: {}, onboarded: false });
  await expect(page.getByRole('button', { name: 'Get started' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.getByLabel('Mathematics', { exact: true }).check();
  await page.getByRole('button', { name: 'Confirm selection' }).click();
  await page.getByRole('link', { name: 'Open syllabus' }).click();
  await expect(page.getByRole('heading', { name: 'Build your own syllabus' })).toBeVisible();
  await page.getByRole('button', { name: 'Add outcome' }).click();
  await page.getByLabel('Chapter').fill('Quadratics');
  await page.getByLabel('Learning outcome').fill('Complete the square');
  await page.getByRole('dialog').getByRole('button', { name: 'Add outcome' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Complete the square', { exact: true })).toBeVisible();
  expect(backend.tables.custom_syllabus_nodes).toHaveLength(2);
});
