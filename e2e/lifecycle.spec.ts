import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { api, isLocal, testAccounts } from './accounts';

const mailbox = 'http://127.0.0.1:55324/api/v1';

test('registration, prior backup, recovery link and new login', async ({page, request,baseURL}) => {
  test.skip(!isLocal);
  const qa = testAccounts();
  let messageId = '';
  const button = (name:string) => page.getByRole('button',{name,exact:true});
  const logout = async () => {
    await button('Open account menu').click();
    const response = page.waitForResponse(r => r.url().startsWith(api + '/auth/v1/logout') && r.request().method() === 'POST');
    await page.getByRole('menuitem',{name:'Sign out'}).click();
    expect((await response).ok()).toBe(true);
    await expect(page.locator('#email')).toBeVisible();
  };
  try {
    await page.goto('/signup');
    const email = await qa.register(page);
    await button('Get started').click();
    await page.getByLabel('Mathematics',{exact:true}).click();
    await button('Confirm selection').click();
    await expect(page.getByRole('link',{name:'Open syllabus'})).toBeVisible();
    console.log('Registration and onboarding passed');
    const data = {subjects:[{id:'math',name:'Maths'}],
      bullets:[{id:'q1',subjectId:'math',mainTopic:'Algebra',subtopic:'Linear',bulletText:'Solve for x',status:'Red',comment:'Check signs'}],
      pastPapers:[1,2].map(i=>({id:'p'+i,subjectId:'math',paper:'Practice A',session:'May/June',year:2025,completed:true,
        totalMarks:20,rawScore:i===1?0:15,createdAt:'2025-11-12T10:00:00Z'}))};
    const upload = async () => {
      await page.goto('/settings');
      await page.getByText('Import an earlier backup',{exact:true}).click();
      await page.locator('input[type=file]').setInputFiles({ name:'legacy.json',mimeType:'application/json',
        buffer:Buffer.from(JSON.stringify({app:'study-buddy-hub',version:4,data}))});
      await page.getByRole('combobox',{name:'Backup subject'}).selectOption('math');
      await page.getByRole('combobox',{name:'Destination subject'}).selectOption({label:'Mathematics'});
      await expect(button('Import selected records')).toBeDisabled();
      await page.getByRole('checkbox',{name:/These records are mine/}).check();
      await button('Import selected records').click();
      await expect(page.getByText(/Import finished for/)).toBeVisible();
    };
    await upload();
    await upload();
    await page.goto('/math/syllabus');
    await expect(page.getByText('Solve for x',{exact:true})).toHaveCount(1);
    await expect(page.getByText('Check signs',{exact:true})).toBeVisible();
    await expect(page.getByLabel('Confidence for Solve for x')).toHaveValue('needs_revision');
    await page.goto('/math/papers');
    await expect(page.getByText('37.5% mean · 2 attempts')).toBeVisible();
    console.log('Backup replay preserved notes, confidence, repeats and zero marks');
    await logout();
    await page.goto('/reset-password');
    await page.locator('#reset-email').fill(email);
    await button('Send reset link').click();
    await expect(page.getByText(/check your inbox/i)).toBeVisible();
    await expect.poll(async () => {
      const search = await request.get(mailbox+'/search',{params:{query:'to:'+email}});
      if (!search.ok()) return false;
      const messages = (await search.json()).messages;
      const match = messages.find((m:{To:{Address:string}[]}) => m.To.length === 1 && m.To[0].Address === email);
      if (!match || !/^[a-z0-9_-]+$/i.test(match.ID)) return false;
      messageId = match.ID;
      return true;
    }).toBe(true);
    const message = await (await request.get(mailbox + '/message/' + messageId)).json();
    if (message.To[0].Address !== email) throw Error('Unexpected recipient');
    const href = String(message.HTML).match(/href="([^"]+type=recovery[^"]*)"/)?.[1]?.replaceAll('&amp;','&');
    if (!href || !href.startsWith(api + '/auth/v1/verify?') || new URL(href).searchParams.get('redirect_to') !== baseURL + '/reset-password') {
      throw Error('Recovery email destination did not match the local QA project');
    }
    try { await page.goto(href); } catch { throw Error('Local recovery redirect failed'); }
    const password = 'Q8u!' + randomUUID();
    await page.locator('#new-password').fill(password);
    await button('Update password').click();
    await button('Continue to dashboard').click();
    await expect(page.getByText('Solve for x')).toBeVisible();
    await logout();
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
    await page.locator('button[type=submit]').click();
    await expect(page.getByText('Solve for x')).toBeVisible();
    await logout();
    console.log('Local mailbox delivery, recovery and login with updated password passed');
  } finally {
    await page.context().close();
    await qa.cleanup();
    if (messageId) {
      const removed = await request.delete(mailbox+'/messages',{data:{IDs:[messageId]}});
      expect(removed.ok()).toBe(true);
    }
  }
});

test('install metadata, static-only caching and offline navigation', async ({page}) => {
  test.skip(!isLocal || !process.env.SBH_TEST_ORIGIN?.endsWith(':4173'));
  await page.goto('/');
  await expect(page.getByTestId('hero-product-preview')).toBeVisible();
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.map((icon:{sizes:string}) => icon.sizes)).toEqual(expect.arrayContaining(['192x192','1024x1024']));
  await page.evaluate(async () => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await expect(page.getByTestId('hero-product-preview')).toBeVisible();
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const origins = await page.evaluate(async () => {
    const origins = new Set<string>();
    for (const key of await caches.keys()) {
      for (const request of await (await caches.open(key)).keys()) origins.add(new URL(request.url).origin);
    }
    return [...origins];
  });
  expect(origins).toEqual([new URL(page.url()).origin]);
  await page.context().setOffline(true);
  await page.goto('/math/syllabus');
  await expect(page.locator('#email')).toBeVisible();
  await page.context().setOffline(false);
});
