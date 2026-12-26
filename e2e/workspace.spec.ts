import { expect, test, type Page } from '@playwright/test';
import { api, isLocal, testAccounts } from './accounts';

const button = (p: Page, name: string) => p.getByRole('button', {name,exact:true});
const label = (p: Page, name: string) => p.getByLabel(name, {exact:true});

async function login(p: Page, account: {email:string;password:string}) {
  await p.goto('/login');
  await p.locator('#email').fill(account.email);
  await p.locator('#password').fill(account.password);
  await p.locator('button[type=submit]').click();
}

async function logout(p: Page) {
  const finished = p.waitForResponse(r => r.url().startsWith(api + '/auth/v1/logout') && r.request().method() === 'POST');
  await button(p, 'Open account menu').click();
  await p.getByRole('menuitem', {name:'Sign out'}).click();
  expect((await finished).ok()).toBe(true);
  await expect(p.locator('#email')).toBeVisible();
  await expect(p.locator('header').getByRole('button',{name:'Open account menu'})).toHaveCount(0);
}

test('account-owned revision, results, planner and account switching', async ({page:p, browser, baseURL}) => {
  const qa = testAccounts();
  const errors: string[] = [];
  p.on('pageerror',e => { errors.push(e.name); console.log('Browser exception',e.name, e.message.replace(/https?:\S+|eyJ\S+/g, '[redacted]').slice(0,130)); });
  p.on('response',async r => {
    if (r.status() >= 400 && r.url().startsWith(api)) {
      const result = await r.json().catch(() => ({}));
      console.log('API', new URL(r.url()).pathname, r.status(), result?.code);
    }
  });
  p.on('requestfailed', r => {if (r.url().startsWith(api)) console.log('Request failed',new URL(r.url()).pathname, r.failure()?.errorText);});
  p.on('console',m => { if (m.type() === 'error') console.log('Browser error',m.text().replace(/https?:\S+|eyJ\S+|sb_\S+/g, '[redacted]').slice(0,75)); });
  p.on('request',r => { if (r.url().includes('.supabase.co/')) expect(new URL(r.url()).origin).toBe(api); });
  const other = await browser.newContext({baseURL});
  try {
    const a = await qa.create();
    const b = await qa.create();
    await login(p,a);
    await button(p,'Get started').click({timeout:30000});
    await p.getByLabel('Mathematics', {exact:true}).click();
    await button(p,'Confirm selection').click();
    await p.getByRole('link',{name:'Open syllabus'}).click();
    await button(p,'Add outcome').click();
    await label(p,'Chapter').fill('Graphs');
    await label(p,'Subtopic (optional)').fill('Polynomials');
    await label(p,'Learning outcome').fill('Sketch a quadratic');
    await p.getByRole('dialog').getByRole('button',{name:'Add outcome'}).click();
    const rating = label(p,'Confidence for Sketch a quadratic');
    await rating.selectOption('needs_revision');
    await expect(rating).toHaveValue('needs_revision');
    await button(p,'Add note').click();
    await label(p,'Your notes').fill('Check the intercepts');
    await button(p,'Save note').click();
    await expect(p.getByText('Check the intercepts')).toBeVisible();
    await button(p,'Set deadline').click();
    await label(p,'Due date').fill('2027-04-15');
    await button(p,'Save changes').click();
    await expect(p.getByRole('dialog')).toHaveCount(0);
    await p.getByRole('link',{name:'Papers',exact:true}).click();
    await button(p,'Log a paper').click();
    await label(p,'Paper name').fill('Algebra practice');
    await label(p,'Mark scored').fill('0');
    await label(p,'Maximum marks').fill('40');
    await button(p,'Save attempt').click();
    await expect(p.getByText('0/40 · 0%')).toBeVisible();
    await button(p,'Repeat paper').click();
    await button(p,'Save plan').click();
    await button(p,'Review plan').click();
    await label(p,'Mark scored').fill('30');
    await button(p,'Save attempt').click();
    await expect(p.getByText('37.5% mean · 2 attempts')).toBeVisible();
    await expect(button(p,'Review plan')).toHaveCount(0);
    await p.getByRole('link',{name:'Planner',exact:true}).click();
    await button(p,'Add event').click();
    await label(p,'Event title').fill('Revise quadratics');
    await label(p,'Start time').fill('16:30');
    await label(p,'Minutes').fill('45');
    await button(p,'Save event').click();
    await expect(p.getByText('Revise quadratics')).toBeVisible();
    await button(p,'Reflect on this week').click();
    await label(p,'Next steps').fill('Graph a cubic');
    await button(p,'Save reflection').click();
    await expect(button(p,'Edit this week')).toBeVisible();
    await p.reload();
    await expect(p.getByText('Revise quadratics')).toBeVisible();
    await expect(button(p,'Edit this week')).toBeVisible();
    await p.goto('/math/syllabus');
    await expect(rating).toHaveValue('needs_revision');
    await expect(p.getByText('Check the intercepts')).toBeVisible();
    console.log('Verified notes, confidence, deadlines, attempts, plans and reflections');
    if (isLocal) {
      await p.context().setOffline(true);
      await expect(p.getByRole('heading',{name:'You’re offline'})).toBeVisible();
      await button(p,'Edit note').click();
      const editor = p.getByRole('dialog').getByRole('textbox',{name:'Your notes'});
      await expect(editor).toHaveValue('Check the intercepts');
      await editor.fill('Unsaved change');
      await button(p,'Save note').click();
      await expect(p.getByRole('dialog').getByRole('alert')).toContainText('offline');
      await expect(editor).toHaveValue('Unsaved change');
      await p.context().setOffline(false);
      await button(p,'Cancel').click();
      await expect(p.getByRole('dialog',{name:'Discard your changes?'})).toBeVisible();
      await button(p,'Keep editing').click();
      await expect(editor).toHaveValue('Unsaved change');
      await button(p,'Cancel').click();
      await button(p,'Discard changes').click();
    }
    await logout(p);
    console.log('First logout passed');
    await login(p,b);
    await button(p,'Get started').click();
    await p.getByLabel('Mathematics',{exact:true}).click();
    await button(p,'Confirm selection').click();
    await p.getByRole('link',{name:'Open syllabus'}).click();
    await expect(p.getByText('Build your own syllabus')).toBeVisible();
    await expect(p.getByText('Check the intercepts')).toHaveCount(0);
    const client = qa.client();
    expect((await client.auth.signInWithPassword({email:b.email,password:b.password})).error).toBeNull();
    for (const table of ['profiles','user_subjects','custom_syllabus_nodes','syllabus_notes','user_syllabus_progress','chapter_deadlines','paper_attempts','calendar_events','weekly_reflections']) {
      const result = await client.from(table).select('user_id').eq('user_id',a.id);
      expect(result.error).toBeNull();
      expect(result.data).toHaveLength(0);
    }
    await client.auth.signOut({scope:'local'});
    await logout(p);
    const fresh = await other.newPage();
    await login(fresh,a);
    await expect(fresh.getByText('Sketch a quadratic')).toBeVisible();
    await expect(fresh.getByText('37.5%', {exact:true})).toBeVisible();
    await logout(fresh);
    expect(errors).toHaveLength(0);
  } catch (reason) {
    if (!p.isClosed()) console.log('Visible headings', await p.locator('h1,h2,[role=alert]').allTextContents());
    throw reason;
  } finally {
    await other.close();
    await p.context().close();
    await qa.cleanup();
  }
});
