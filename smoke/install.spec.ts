import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, phone, test, visit } from './test';

// The browser's own offer depends on the machine, so these tests send a made-up one.
const card = (page: Page) => page.getByRole('complementary', { name: /install/i });
const button = (page: Page, name: string) => card(page).getByRole('button', { name });
const wcag = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Hides real offers, and pretends to be a browser without them if asked to. */
async function prepare(page: Page, supported = true) {
  await page.addInitScript(supported => {
    window.addEventListener('beforeinstallprompt', event => { if (event.isTrusted) event.stopImmediatePropagation(); });
    if (!supported) for (let place = window; place; place = Object.getPrototypeOf(place)) Reflect.deleteProperty(place, 'onbeforeinstallprompt');
  }, supported);
  await page.clock.install();
}
const offer = (page: Page, outcome = 'accepted') => page.evaluate(outcome => {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: async () => { if (outcome === 'refused') throw Error('refused'); document.documentElement.dataset.prompted = 'yes'; },
    userChoice: Promise.resolve({ outcome }),
  });
  window.dispatchEvent(event);
}, outcome);
const prompted = (page: Page) => page.evaluate(() => document.documentElement.dataset.prompted === 'yes');
async function land(page: Page, outcome?: string) {
  await visit(page, '/', { signedIn: false });
  await expect(page.locator('h1')).toBeVisible();
  if (outcome) await offer(page, outcome);
}

test('the invitation waits, opens the browser’s dialog on a click and then stays away', async ({ page }) => {
  await prepare(page);
  await land(page, 'accepted');
  await page.clock.runFor(4_500);
  await expect(card(page)).toHaveCount(0);
  await page.clock.runFor(2_000);
  await expect(card(page)).toBeVisible();
  // It appears without taking the focus or opening anything.
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  expect(await prompted(page)).toBe(false);
  await button(page, 'Install app').click();
  await expect(card(page)).toHaveCount(0);
  expect(await prompted(page)).toBe(true);
  await land(page, 'accepted');
  await page.clock.runFor(10_000);
  await expect(card(page)).toHaveCount(0);
});

for (const [answer, leave] of Object.entries({
  'Not now': (page: Page) => button(page, 'Not now').click(),
  Escape: async (page: Page) => { await button(page, 'Not now').focus(); await page.keyboard.press('Escape'); },
  'a cancelled dialog': (page: Page) => button(page, 'Install app').click(),
})) test('the invitation respects ' + answer + ' on the next visit', async ({ page }) => {
  await prepare(page);
  await land(page, 'dismissed');
  await page.clock.runFor(6_500);
  await page.evaluate(() => window.scrollTo(0, 500));
  await leave(page);
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator('#main-content')).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(500);
  await land(page, 'dismissed');
  await page.clock.runFor(10_000);
  await expect(card(page)).toHaveCount(0);
});

test('a refused dialog leads to written steps', async ({ page }) => {
  await prepare(page);
  await land(page, 'refused');
  await page.clock.runFor(6_500);
  await button(page, 'Install app').click();
  await expect(page.getByRole('heading', { name: 'How to install the app' })).toBeFocused();
  await expect(card(page)).toContainText('Open the browser’s menu');
  await button(page, 'Got it').click();
  await expect(card(page)).toHaveCount(0);
});

test('no invitation without an offer, in the installed app or on the forms', async ({ page }) => {
  await prepare(page);
  await land(page);
  await page.clock.runFor(10_000);
  await expect(card(page)).toHaveCount(0);
  // A late offer still counts.
  await offer(page);
  await expect(card(page)).toBeVisible();
  // Leaving for a form takes the invitation away, and it doesn't follow.
  await page.getByRole('link', { name: 'Log in' }).first().click();
  await page.locator('#email').fill('student@example.com');
  await page.clock.runFor(10_000);
  await expect(card(page)).toHaveCount(0);
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = query => query === '(display-mode: standalone)' ? { ...real('all'), matches: true } as MediaQueryList : real(query);
  });
  await land(page, 'accepted');
  await page.clock.runFor(10_000);
  await expect(card(page)).toHaveCount(0);
});

test('the invitation waits for an open menu and gives way to an update', async ({ page }) => {
  await prepare(page);
  await land(page, 'accepted');
  await page.getByRole('button', { name: /theme/i }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.clock.runFor(10_000);
  await expect(page.locator('.landing-install')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.clock.runFor(1_500);
  await expect(card(page)).toBeVisible();
  await page.evaluate(() => {
    const update = document.createElement('aside');
    update.setAttribute('aria-label', 'Application update');
    document.body.append(update);
  });
  await expect(card(page)).toBeHidden();
  await page.evaluate(() => document.querySelector('[aria-label="Application update"]').remove());
  await expect(card(page)).toBeVisible();
});

test.describe('on an iPhone', () => {
  test.use({ ...phone, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1' });

  test('the invitation explains the Home Screen', async ({ page }) => {
    await prepare(page, false);
    await land(page);
    await page.clock.runFor(6_500);
    await button(page, 'Install app').tap();
    await expect(card(page)).toContainText('Choose Add to Home Screen');
    await button(page, 'Got it').tap();
    await expect(card(page)).toHaveCount(0);
  });
});

test.describe('in Firefox on a computer', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0' });

  test('there is no invitation, because it can’t install the app', async ({ page }) => {
    await prepare(page, false);
    await land(page);
    await page.clock.runFor(10_000);
    await expect(card(page)).toHaveCount(0);
  });
});

for (const colorScheme of ['light', 'dark'] as const) {
  test('the invitation and its steps are accessible and fit every screen: ' + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await prepare(page);
    await land(page, 'refused');
    await page.clock.runFor(6_500);
    for (const view of ['offer', 'steps']) {
      if (view === 'steps') await button(page, 'Install app').click();
      const { violations } = await new AxeBuilder({ page }).withTags(wcag).analyze();
      expect(violations.map(item => item.id), view).toEqual([]);
      for (const [width, height] of [[320, 568], [390, 844], [844, 390], [768, 1024], [1024, 768], [1280, 800]]) {
        await page.setViewportSize({ width, height });
        const box = await card(page).boundingBox();
        const at = view + ' at ' + width;
        expect(box.x, at).toBeGreaterThanOrEqual(8);
        expect(box.x + box.width, at).toBeLessThanOrEqual(width - 8);
        expect(box.y, at).toBeGreaterThanOrEqual(64);
        expect(box.y + box.height, at).toBeLessThanOrEqual(height - 8);
        for (const target of await card(page).getByRole('button').all()) expect((await target.boundingBox()).height, at).toBeGreaterThanOrEqual(44);
      }
    }
  });
}

test('signed in, Settings keeps the button and the steps, and nothing pops up', async ({ page }) => {
  await prepare(page);
  await visit(page, '/settings');
  const summary = page.getByText('Install on a phone, tablet or computer');
  await expect(summary).toBeVisible();
  await offer(page, 'dismissed');
  await page.clock.runFor(10_000);
  await expect(page.locator('.landing-install')).toHaveCount(0);
  await summary.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Install app' }).click();
  await expect(page.getByText('Not installed. You can still install it from the browser’s menu.')).toBeVisible();
  await expect(summary).toBeFocused();
  await expect(page.getByText('Add to Home Screen').first()).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect(page.getByText('The app is installed on this device.')).toBeVisible();
});
