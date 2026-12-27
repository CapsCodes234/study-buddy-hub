import type { Page } from '@playwright/test';
import { returningStudent } from './backend';
import { belowHeader, expect, phone, scrollTop, test, visit } from './test';

const jump = (page: Page) => page.getByLabel('Jump to topic');
const opened = (page: Page) => page.locator('main h3 button[aria-expanded=true]');

async function choose(page: Page, number: number) {
  const value = await jump(page).locator('option').nth(number).getAttribute('value');
  await jump(page).selectOption(value);
}

/** The chosen topic is the only open one, has focus, and starts just below the header. */
async function expectLanded(page: Page, topic: string) {
  await expect(opened(page)).toHaveCount(1);
  await expect(opened(page)).toContainText(topic);
  await expect(opened(page)).toBeFocused();
  await expect(opened(page)).toBeInViewport({ ratio: 1 });
  const gap = await belowHeader(opened(page));
  expect(gap).toBeGreaterThanOrEqual(8);
  expect(gap).toBeLessThanOrEqual(40);
}

for (const [size, options] of [['desktop', {}], ['phone', phone]] as const) {
  test.describe(size, () => {
    test.use(options);

    test('choosing a topic opens it below the header', async ({ page }) => {
      await visit(page, '/math/syllabus');
      await expect(opened(page)).toContainText('Quadratics');
      const steps = [[2, 'Functions'], [20, 'Momentum'], [3, 'Coordinate geometry'], [7, 'Differentiation'], [8, 'Integration']] as const;
      for (const [number, topic] of steps) {
        await choose(page, number);
        await expectLanded(page, topic);
      }
    });

    test('the last of several quick choices wins', async ({ page }) => {
      await visit(page, '/math/syllabus');
      await expect(opened(page)).toContainText('Quadratics');
      const values = await jump(page).locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value));
      await jump(page).evaluate((element: HTMLSelectElement, choices) => {
        const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        for (const choice of choices) {
          set.call(element, choice);
          element.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }, [values[5], values[9], values[27], values[15]]);
      await expectLanded(page, 'Vectors');
    });

    test('the open topic can be chosen again after scrolling away', async ({ page }) => {
      await visit(page, '/math/syllabus');
      await choose(page, 7);
      await expectLanded(page, 'Differentiation');
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.getByRole('button', { name: 'Go to the open topic' }).click();
      await expectLanded(page, 'Differentiation');
    });
  });
}

test('topic navigation keeps the page of outcomes, history and filters', async ({ page }) => {
  await visit(page, '/math/syllabus');
  await choose(page, 7);
  await expectLanded(page, 'Differentiation');
  const first = page.getByText('Outcome 7.1 in differentiation', { exact: true });
  await expect(page.getByText('1–50 of 120', { exact: true })).toBeVisible();
  await expect(first).toBeVisible();
  await page.getByRole('button', { name: 'Next outcomes' }).click();
  await expect(page.getByText('51–100 of 120', { exact: true })).toBeVisible();
  await expect(page.getByText('Outcome 7.51 in differentiation', { exact: true })).toBeVisible();
  await expect(first).toHaveCount(0);
  await page.goBack();
  await expect(first).toBeVisible();
  await page.goBack();
  await expect(opened(page)).toContainText('Quadratics');

  await page.getByLabel('Academic stage').selectOption('A2');
  await expect(page.getByText(/outcomes in 20 topics/)).toBeVisible();
  await choose(page, 5);
  await expectLanded(page, 'Numerical solutions');
  await expect(page).toHaveURL(/stage=A2/);
  await page.getByLabel('Search syllabus').fill('Outcome 21.');
  await expect(opened(page)).toContainText('Newton’s laws of motion');
  await page.getByLabel('Search syllabus').fill('nothing like this');
  await expect(page.getByRole('heading', { name: 'No outcomes match' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByText(/outcomes in 20 topics/)).toBeVisible();
});

test('arrow keys preview topics without losing the list', async ({ page }) => {
  await visit(page, '/math/syllabus');
  await jump(page).focus();
  await page.keyboard.press('ArrowDown');
  await expect(opened(page)).toContainText('Functions');
  await expect(jump(page)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(opened(page)).toContainText('Coordinate geometry');
  await expect(jump(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expectLanded(page, 'Coordinate geometry');
});

test('links to one outcome still open that outcome', async ({ page }) => {
  const outcome = returningStudent().custom_syllabus_nodes.find(row => row.title === 'Outcome 20.3 in momentum');
  await visit(page, '/math/syllabus?highlight=' + outcome.id);
  const row = page.locator('[id="' + outcome.id + '"]');
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport();
  expect(await belowHeader(row)).toBeGreaterThanOrEqual(0);
  await expect(opened(page)).toContainText('Momentum');
});

test('typing right after opening a link to one outcome keeps every letter', async ({ page }) => {
  const outcome = returningStudent().custom_syllabus_nodes.find(row => row.title === 'Outcome 20.3 in momentum');
  await visit(page, '/math/syllabus?highlight=' + outcome.id);
  await expect(page.locator('[id="' + outcome.id + '"]')).toBeFocused();
  // On a slow phone the next letter arrives before the address has changed.
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  const search = page.getByLabel('Search syllabus');
  await search.pressSequentially('numerical', { delay: 30 });
  await expect(search).toHaveValue('numerical');
  await expect(page.getByText(/^\d+ of \d+ outcomes in 1 topic$/)).toBeVisible();
  await expect(opened(page)).toContainText('Numerical solutions');
  await expect(page).not.toHaveURL(/highlight/);
});

test('a revision task leads to its outcome, and Back returns to the task', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await visit(page, '/exams');
  const link = page.getByRole('link', { name: 'Review Quadratics' });
  await link.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy({ top: 120, behavior: 'instant' }));
  const position = await scrollTop(page);
  expect(position).toBeGreaterThan(0);
  await link.evaluate((element: HTMLElement) => element.click());
  await expect(page.getByText('Outcome 1.1 in quadratics', { exact: true })).toBeInViewport();
  await page.goBack();
  await expect(link).toBeVisible();
  await expect.poll(() => scrollTop(page)).toBe(position);
});
