import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { credentials } from './backend';
import { expect, phone, test, visit } from './test';

const forms = [
  { name: 'sign in', path: '/login', field: '#password', autocomplete: 'current-password', signedIn: false },
  { name: 'create account', path: '/signup', field: '#password', autocomplete: 'new-password', signedIn: false },
  { name: 'new password', path: '/reset-password', field: '#new-password', autocomplete: 'new-password', signedIn: true },
];

async function checkVisibility(page: Page, field: Locator, press: (button: Locator) => Promise<void>) {
  const show = page.getByRole('button', { name: 'Show password', exact: true });
  const hide = page.getByRole('button', { name: 'Hide password', exact: true });
  await expect(field).toHaveAttribute('type', 'password');
  await field.fill('Readable 2026');
  await field.focus();
  const before = await field.boundingBox();
  const target = await show.boundingBox();
  expect(target.width).toBeGreaterThanOrEqual(44);
  expect(target.height).toBeGreaterThanOrEqual(44);

  await press(show);
  await expect(field).toHaveAttribute('type', 'text');
  await expect(field).toBeFocused();
  expect(await field.boundingBox()).toEqual(before);
  await page.keyboard.type('!');
  await expect(field).toHaveValue('Readable 2026!');

  await press(hide);
  await expect(field).toHaveAttribute('type', 'password');
  await expect(field).toHaveValue('Readable 2026!');

  await show.focus();
  await page.keyboard.press('Space');
  await expect(field).toHaveAttribute('type', 'text');
  await expect(hide).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(field).toHaveAttribute('type', 'password');
}

for (const form of forms) {
  test('password can be shown and hidden: ' + form.name, async ({ page }) => {
    const backend = await visit(page, form.path, { signedIn: form.signedIn });
    const field = page.locator(form.field);
    await expect(field).toHaveAttribute('autocomplete', form.autocomplete);
    const sent = () => backend.calls.filter(call => call.path.startsWith('/auth/v1/') && call.method !== 'GET').length;
    const before = sent();
    await checkVisibility(page, field, button => button.click());
    // None of this may submit the form or change the address.
    expect(sent()).toBe(before);
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(form.path);
  });
}

test.describe('on a phone', () => {
  test.use(phone);

  test('password can be shown and hidden by touch', async ({ page }) => {
    await visit(page, '/login', { signedIn: false });
    await checkVisibility(page, page.locator('#password'), button => button.tap());
  });

  test('account menu fits the screen and closes on an outside tap', async ({ page }) => {
    await visit(page, '/');
    await page.getByRole('button', { name: 'Open account menu' }).tap();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    for (const item of await menu.getByRole('menuitem').all()) expect((await item.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.touchscreen.tap(60, 700);
    await expect(menu).toHaveCount(0);
  });
});

test('signing in hides the password again and keeps it after an error', async ({ page }) => {
  await visit(page, '/login', { signedIn: false });
  const field = page.locator('#password');
  await page.locator('#email').fill(credentials.email);
  await field.fill('not the password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Check your email and password');
  await expect(field).toHaveAttribute('type', 'password');
  await expect(field).toHaveValue('not the password');
  await field.fill(credentials.password);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Welcome, Sample' })).toBeVisible();
});

/** Opens the menu and waits until it listens for Escape and outside clicks, which starts just after it appears. */
async function openMenu(page: Page) {
  await page.getByRole('button', { name: 'Open account menu' }).click();
  await expect(page.getByRole('menu')).toBeFocused();
  await page.evaluate(() => new Promise(done => setTimeout(done)));
}

test('account menu: mouse, keyboard and focus', async ({ page }) => {
  const backend = await visit(page, '/');
  const trigger = page.getByRole('button', { name: 'Open account menu' });
  const menu = page.getByRole('menu');
  const settings = page.getByRole('menuitem', { name: 'Settings' });
  const signOut = page.getByRole('menuitem', { name: 'Sign out' });
  const ring = (item: Locator) => item.evaluate(async element => {
    // The ring fades in and out. Look at it once nothing is changing any more.
    await Promise.allSettled(element.getAnimations().map(animation => animation.finished));
    const { outlineStyle, boxShadow } = getComputedStyle(element);
    // Tailwind leaves transparent, zero-width shadows behind when no ring is drawn.
    return outlineStyle !== 'none' && getComputedStyle(element).outlineColor !== 'rgba(0, 0, 0, 0)' || /[1-9]\d*px/.test(boxShadow);
  });

  // A pointer only tints the item under it.
  await trigger.click();
  await settings.hover();
  await expect(settings).toBeFocused();
  expect(await ring(settings)).toBe(false);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();

  // The keyboard gets a visible ring, wraps, and leaves focus where it started.
  await page.keyboard.press('Enter');
  await expect(settings).toBeFocused();
  expect(await ring(settings)).toBe(true);
  await page.keyboard.press('ArrowDown');
  await expect(signOut).toBeFocused();
  await page.keyboard.press('Home');
  await expect(settings).toBeFocused();
  await page.keyboard.press('End');
  await expect(signOut).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();

  await openMenu(page);
  await page.mouse.click(200, 600);
  await expect(menu).toHaveCount(0);

  await trigger.click();
  await settings.click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();

  await trigger.click();
  await signOut.click();
  await expect(page.locator('#email')).toBeVisible();
  // This device is signed out first. The request to the server follows.
  await expect.poll(() => backend.calls.some(call => call.path === '/auth/v1/logout')).toBe(true);
});

test('leaving the workspace to change a password, and coming back', async ({ page }) => {
  await visit(page, '/settings');
  // The header disappears here. Anything still watching it would raise an uncaught error, which fails the test.
  await page.getByRole('link', { name: 'Change password' }).click();
  await expect(page.locator('#new-password')).toBeVisible();
  await expect(page.locator('header')).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.style.scrollPaddingTop)).toMatch(/calc\(1rem \+ \d+px\)|calc\(\d+px \+ 1rem\)/);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test('account menu is accessible and stays on screen: ' + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await visit(page, '/');
    for (const width of [320, 390, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 640 });
      await openMenu(page);
      const box = await page.getByRole('menu').boundingBox();
      expect(box.x, 'left edge at ' + width).toBeGreaterThanOrEqual(8);
      expect(box.x + box.width, 'right edge at ' + width).toBeLessThanOrEqual(width - 8);
      if (width === 390) {
        const { violations } = await new AxeBuilder({ page }).include('[role=menu]').analyze();
        expect(violations.map(item => item.id)).toEqual([]);
      }
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
    }
  });
}
