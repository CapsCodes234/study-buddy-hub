import { expect, phone, scrollTop, test, visit } from './test';

test('closing a form asks before discarding typed work', async ({ page }) => {
  await visit(page, '/math/syllabus');
  const dialog = page.getByRole('dialog');
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });

  // Nothing was typed, so nothing needs a question.
  await page.getByRole('button', { name: 'Edit note' }).first().click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: 'Edit note' }).first().click();
  const note = dialog.getByLabel('Your notes');
  await note.fill('Remember the discriminant');
  for (const leave of [() => page.keyboard.press('Escape'), () => button('Close').click(), () => button('Cancel').click()]) {
    await leave();
    await expect(dialog.getByRole('heading', { name: 'Discard your changes?' })).toBeVisible();
    await expect(button('Keep editing')).toBeFocused();
    await button('Keep editing').click();
    await expect(note).toHaveValue('Remember the discriminant');
  }
  await button('Cancel').click();
  await button('Discard changes').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Remember the discriminant')).toHaveCount(0);
});

test('a failed save keeps the form and its text', async ({ page }) => {
  const backend = await visit(page, '/exams?new=task');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Task title')).toBeFocused();
  await page.keyboard.type('Practise vectors');
  backend.fails = request => request.method() === 'POST' && request.url().includes('calendar_events');
  await dialog.getByRole('button', { name: 'Save task' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByLabel('Task title')).toHaveValue('Practise vectors');
  backend.fails = () => false;
  await dialog.getByRole('button', { name: 'Save task' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Practise vectors', { exact: true })).toBeVisible();
});

test('several outcomes can be added without reopening the form', async ({ page }) => {
  const backend = await visit(page, '/physics/syllabus');
  await page.getByRole('button', { name: 'Add outcome', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  const outcome = dialog.getByLabel('Learning outcome');
  await dialog.getByLabel('Chapter').fill('Electricity');
  for (const [i, text] of ['Define charge', 'Use I = Q / t'].entries()) {
    await outcome.fill(text);
    await dialog.getByRole('button', { name: 'Save and add another' }).click();
    await expect(dialog.getByRole('status')).toContainText(i + 1 + ' added');
    await expect(outcome).toBeFocused();
    await expect(outcome).toHaveValue('');
    await expect(dialog.getByLabel('Chapter')).toHaveValue('Electricity');
  }
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toHaveCount(0);
  const nodes = backend.tables.custom_syllabus_nodes;
  const chapter = nodes.filter(row => row.title === 'Electricity');
  expect(chapter).toHaveLength(1);
  expect(nodes.filter(row => row.parent_id === chapter[0].id).map(row => row.title)).toEqual(['Define charge', 'Use I = Q / t']);
});

test('a rating shows at once, keeps focus, and saves the last choice', async ({ page }) => {
  const backend = await visit(page, '/math/syllabus');
  const rating = page.getByLabel('Confidence for Outcome 1.1 in quadratics');
  const sent = () => backend.calls.filter(call => call.path.endsWith('/set_syllabus_progress')).map(call => call.body.p_confidence_status);
  await expect(rating).toHaveValue('not_started');
  let answer: () => void;
  backend.gate = new Promise(done => { answer = done; });
  await rating.focus();
  for (const state of ['in_progress', 'needs_revision', 'confident']) {
    await page.keyboard.press('ArrowDown');
    await expect(rating).toHaveValue(state);
    await expect(rating).toBeFocused();
  }
  await expect(page.getByText('Saving…')).toBeVisible();
  // The first choice is on its way. The second is replaced before it can be sent.
  await expect.poll(sent).toEqual(['amber']);
  answer();
  await expect.poll(sent).toEqual(['amber', 'green']);
  await expect(page.getByText('Saving…')).toHaveCount(0);
  await expect(rating).toHaveValue('confident');
  await expect(rating).toBeFocused();

  backend.fails = request => request.url().endsWith('/set_syllabus_progress');
  await rating.selectOption('in_progress');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(rating).toHaveValue('confident');
});

test('a finished task leaves a keyboard user in the list', async ({ page }) => {
  await visit(page, '/exams');
  await page.getByRole('checkbox', { name: 'Complete Revise quadratics' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('checkbox', { name: 'Complete Revise quadratics' })).toHaveCount(0);
  await expect(page.locator('li:focus')).toContainText('Integration practice');
});

test('completing a task and archiving a subject can be undone', async ({ page }) => {
  const backend = await visit(page, '/exams');
  const task = page.getByRole('checkbox', { name: 'Complete Revise quadratics' });
  await task.check();
  await expect(task).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(task).toBeVisible();
  expect(backend.tables.calendar_events.find(row => row.title === 'Revise quadratics').completed_at).toBeNull();

  await page.goto('/subjects');
  const archive = page.getByRole('button', { name: 'Archive Physics' });
  await archive.click();
  await expect(archive).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Restore Physics' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(archive).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore Physics' })).toHaveCount(0);
});

test('overdue work and finished deadlines are easy to find', async ({ page }) => {
  const backend = await visit(page, '/exams');
  await page.getByRole('button', { name: '1 overdue Review' }).click();
  await expect(page.getByLabel('Planner view')).toHaveValue('overdue');
  await expect(page.getByText('Redo the vectors worksheet')).toBeVisible();

  backend.tables.chapter_deadlines[0].status = 'completed';
  await page.goto('/exams');
  await expect(page.getByText('All chapter deadlines are completed.')).toBeVisible();
  await page.getByText('Completed (1)').click();
  await expect(page.getByRole('button', { name: 'Edit deadline' })).toBeVisible();
});

test('a file dropped on the import window is read there', async ({ page }) => {
  await visit(page, '/physics/syllabus?import=1');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Choose a CSV or PDF')).toBeVisible();
  const drop = (text: string) => dialog.evaluate((element, csv) => {
    const data = new DataTransfer();
    data.items.add(new File([csv], 'dropped.csv', { type: 'text/csv' }));
    const event = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data });
    element.dispatchEvent(event);
    // An event the page does not handle would open the file instead of the app.
    return event.defaultPrevented;
  }, text);
  expect(await drop('Topic,Outcome\nMatrices,Multiply two matrices')).toBe(true);
  await expect(dialog.getByText('1 new · 0 duplicates skipped')).toBeVisible();
  expect(await drop('Topic,Outcome\nOther,Replace the review')).toBe(true);
  await expect(dialog.getByText('1 new · 0 duplicates skipped')).toBeVisible();
  await dialog.getByRole('button', { name: 'Import rows' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Matrices', { exact: true })).toBeVisible();
});

test('notifications follow the theme chosen in the app', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await visit(page, '/settings');
  await page.getByRole('combobox', { name: 'Theme', exact: true }).selectOption('dark');
  await page.getByRole('button', { name: 'Archive Physics' }).click();
  await expect(page.locator('[data-sonner-toaster]')).toHaveAttribute('data-theme', 'dark');
});

test.describe('on a phone', () => {
  test.use(phone);

  test('Back returns to the same place, and a new page starts at the top', async ({ page }) => {
    await visit(page, '/');
    await expect(page.getByRole('heading', { name: 'Recent papers' })).toBeVisible();
    await page.evaluate(() => window.scrollTo({ top: 700, behavior: 'instant' }));
    await expect.poll(() => scrollTop(page)).toBe(700);
    await page.locator('main').getByRole('link', { name: 'Notes', exact: true }).evaluate((element: HTMLElement) => element.click());
    await expect(page.getByRole('heading', { name: 'Choose a subject' })).toBeVisible();
    expect(await scrollTop(page)).toBe(0);
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Recent papers' })).toBeVisible();
    await expect.poll(() => scrollTop(page)).toBe(700);
  });

  test('Manage subjects opens at the list of subjects', async ({ page }) => {
    await visit(page, '/');
    await page.getByRole('button', { name: 'Subjects', exact: true }).tap();
    await page.getByRole('menuitem', { name: 'Manage subjects' }).tap();
    await expect(page.getByRole('heading', { name: 'Active subjects' })).toBeInViewport();
    await expect(page.locator('#manage')).toBeFocused();
  });
});
