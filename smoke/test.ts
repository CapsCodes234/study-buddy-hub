import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { Backend, returningStudent, type BackendOptions } from './backend';

/** An uncaught error fails any test, whatever that test set out to check. */
export const test = base.extend<{ uncaught: void }>({
  uncaught: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await use();
    expect(errors).toEqual([]);
  }, { auto: true }],
});
export { expect };

export const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

/** Opens the app as a returning student unless told otherwise. */
export async function visit(page: Page, path: string, { signedIn = true, ...options }: BackendOptions & { signedIn?: boolean } = {}) {
  const backend = await new Backend({ tables: returningStudent(), ...options }).attach(page, { signedIn });
  await page.goto(path);
  return backend;
}

/** Pixels between the sticky header and an element. A negative number means the header covers it. */
export const belowHeader = (target: Locator) => target.evaluate(element =>
  Math.round(element.getBoundingClientRect().top - document.querySelector('header').getBoundingClientRect().bottom));

export const scrollTop = (page: Page) => page.evaluate(() => Math.round(window.scrollY));
