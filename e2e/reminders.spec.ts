import { chromium, expect, test, type Page } from '@playwright/test';
import { api, testAccounts } from './accounts';

const bindingKey = '/__sbh-reminder-binding';
const button = (page: Page, name: string) => page.getByRole('button',{name,exact:true});
const connect = (page: Page) => button(page,'Connect this device');
const toggle = (page: Page) => page.getByRole('switch',{name:'Reminders on all connected devices'});

async function setup(page: Page, user: {email:string;password:string}) {
  await page.goto('/login');
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  await page.locator('button[type=submit]').click();
  await button(page,'Get Started').click();
  await page.getByLabel('Mathematics',{exact:true}).check();
  await button(page,'Confirm Selection').click();
  await page.getByRole('link',{name:'Open syllabus'}).waitFor();
  await page.goto('/exams');
  await page.getByRole('link',{name:'Reminders',exact:true}).click();
  await expect(toggle(page)).not.toBeChecked();
}

async function signOut(page: Page) {
  await button(page,'Open account menu').click();
  await page.getByRole('menuitem',{name:'Sign out'}).click();
  await page.locator('#email').waitFor();
  await expect.poll(()=>page.evaluate(async key=>!!(await caches.match(key)),bindingKey)).toBe(false);
}

async function deviceStatus(page: Page) {
  return page.locator('#reminders [role=status], #reminders [role=alert]').allTextContents();
}

async function alerts(page: Page) {
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return (await reg.getNotifications()).map(n => ({title:n.title,body:n.body,tag:n.tag}));
  });
}

// Explicit opt-in only. No real user browser profile or account is used.
test('native browser subscription, private Web Push, device controls and account switch', async ({baseURL})=>{
  test.skip(process.env.SBH_NATIVE_PUSH !== '1', 'Needs an isolated supported browser with a working OS push service.');
  const qa = testAccounts();
  const context = await chromium.launchPersistentContext('',{
    baseURL,channel:process.env.SBH_BROWSER,headless:true,ignoreDefaultArgs:['--disable-background-networking'],
    args:['--disable-sync'],viewport:{width:820,height:1180},
  });
  const page = await context.newPage();
  const errors:string[]=[];
  page.on('pageerror', e=>errors.push(e.name));
  page.on('response', r=>{
    if (r.url().startsWith(api + '/functions/v1/study-reminders')) console.log('device gateway',r.status());
  });
  try {
    await context.grantPermissions(['notifications'],{origin:baseURL});
    const account = await qa.create();
    await setup(page,account);
    await expect(connect(page)).toBeVisible();
    await page.getByText('Categories, timing and quiet hours').click();
    await page.getByLabel('Default reminder time').selectOption('30');
    await page.getByLabel('Reminder time zone').selectOption('Europe/London');
    await page.getByLabel('Quiet hours',{exact:true}).check();
    await button(page,'Save zone and quiet hours').click();
    await expect(toggle(page)).toBeEnabled();
    await page.getByLabel('Today’s plan at 8 am').check();
    await expect(toggle(page)).toBeEnabled();
    await page.reload();
    await page.getByText('Categories, timing and quiet hours').click();
    await expect(page.getByLabel('Today’s plan at 8 am')).toBeChecked();
    await expect(page.getByLabel('Default reminder time')).toHaveValue('30');
    await expect(page.getByLabel('Reminder time zone')).toHaveValue('Europe/London');
    await expect(page.getByLabel('Quiet hours',{exact:true})).toBeChecked();
    await page.getByLabel('Quiet hours',{exact:true}).uncheck();
    await button(page,'Save zone and quiet hours').click();
    await expect(toggle(page)).toBeEnabled();
    await page.getByText('Categories, timing and quiet hours').click();
    await toggle(page).check();
    await expect(toggle(page)).toBeEnabled();
    await page.getByLabel('Device name').fill('QA Edge');
    await connect(page).click();
    const send = button(page, 'Send test');
    await send.or(page.locator('#reminders [role=alert]')).waitFor({timeout:60000});
    console.log('registration',await deviceStatus(page));
    await expect(send).toBeEnabled();
    await send.click();
    await expect(send).toBeEnabled({timeout:30000});
    console.log('provider',await deviceStatus(page));
    await expect(page.getByText(/push service accepted your test/)).toBeVisible({timeout:2000});
    await expect.poll(()=>alerts(page),{timeout:60000,intervals:[500,1000,2000]}).toContainEqual({
      title:'Study Buddy Hub', body:'Test reminder received on this device.', tag:'study-buddy-test',
    });
    console.log('Received a real Web Push with app open');
    await toggle(page).uncheck();
    await expect(send).toBeDisabled();
    await expect.poll(()=>alerts(page)).toEqual([]);
    await toggle(page).check();
    await expect(send).toBeEnabled();
    await signOut(page);
    const client = qa.client();
    const result = await client.auth.signInWithPassword({email:account.email,password:account.password});
    expect(!!result.error).toBe(false);
    const after = await client.functions.invoke('study-reminders',{body:{action:'info'}});
    expect(after.data?.devices).toEqual([]);
    await setup(page,await qa.create());
    await expect(connect(page)).toBeVisible();
    await expect(page.getByText('QA Edge',{exact:false})).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await qa.cleanup();
  }
});
