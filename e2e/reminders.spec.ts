import { chromium, expect, test, type Page } from '@playwright/test';
import { api, isLocal, testAccounts } from './accounts';
import { watchAlerts } from './alerts';

const bindingKey = '/__sbh-reminder-binding';
const button = (page: Page, name: string) => page.getByRole('button',{name,exact:true});
const connect = (page: Page) => button(page,'Connect this device');
// A fresh profile can still be downloading the app. The button is enabled once the worker is active.
async function connectReadyDevice(page: Page) {
  await expect(connect(page)).toBeEnabled({timeout:120000});
  await connect(page).click();
}
const toggle = (page: Page) => page.getByRole('switch',{name:'Reminders on all connected devices'});
const until = (time: number) => new Promise(done => setTimeout(done, Math.max(0, time - Date.now())));

async function setup(page: Page, user: {email:string;password:string}) {
  await page.goto('/login');
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  await page.locator('button[type=submit]').click();
  await button(page,'Get started').click();
  await page.getByLabel('Mathematics',{exact:true}).check();
  await button(page,'Confirm selection').click();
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
  const browserLog = await watchAlerts(context, baseURL!);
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
    await connectReadyDevice(page);
    const send = button(page, 'Send test');
    await send.or(page.locator('#reminders [role=alert]')).waitFor({timeout:60000});
    console.log('registration',await deviceStatus(page));
    await expect(send).toBeEnabled();
    await send.click();
    await expect(send).toBeEnabled({timeout:30000});
    console.log('provider',await deviceStatus(page));
    await expect(page.getByText(/push service accepted your test/)).toBeVisible({timeout:2000});
    console.log('Real Web Push with app open', await browserLog.expectAlert({
      title:'Study Buddy Hub', body:'Test reminder received on this device.', tag:'study-buddy-test',
    }, 60000));
    await toggle(page).uncheck();
    await expect(send).toBeDisabled();
    await expect.poll(()=>alerts(page)).toEqual([]);
    await toggle(page).check();
    await expect(send).toBeEnabled();
    // Simulate subscription loss without changing the student's permission.
    // Exercise the real browser renewal path and the authenticated registration.
    if (isLocal) {
      const lost = await page.evaluate(async () =>
        (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe());
      expect(lost).toBe(true);
      const renewed = page.waitForResponse(r => r.url() === api+'/functions/v1/study-reminders' &&
        r.request().method()==='POST' && r.request().postDataJSON()?.action==='register');
      await page.reload();
      expect((await renewed).ok()).toBe(true);
      await expect.poll(()=>page.evaluate(async key=>{
        const local = await (await caches.match(key))?.json();
        const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
        if (!sub || !local?.enabled) return false;
        const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sub.endpoint));
        return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')===local.fingerprint;
      },bindingKey)).toBe(true);
      console.log('Lost subscription renewed with a matching local binding');
    }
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

// The scheduler must be active on the verified target. No manual tick or simulated event.
// Freezing a page seconds after minimizing is harsher than normal use, where browsers wait minutes.
// Three tasks due together give one alert. A device rests for two minutes after an alert,
// so a second one could come up to three minutes later. One test waits that long.
for (const [background, tasks, watch] of [['minimized', 3, 195], ['minimized and frozen', 1, 65]] as const) test(`scheduled private reminder to ${background} and closed Study Buddy tabs`,async ({baseURL})=>{
  test.skip(process.env.SBH_SCHEDULED_PUSH !== '1','Requires a running scheduler and native OS delivery.');
  test.setTimeout(600000);
  const qa = testAccounts();
  const launch = () => chromium.launchPersistentContext('',{
    baseURL,channel:process.env.SBH_BROWSER,headless:true,ignoreDefaultArgs:['--disable-background-networking'],
    args:['--disable-sync'],viewport:{width:768,height:1024},
  });
  const first = await launch();
  const second = await launch();
  try {
    const logs = [await watchAlerts(first, baseURL!), await watchAlerts(second, baseURL!)];
    const account=await qa.create();
    await first.grantPermissions(['notifications'],{origin:baseURL});
    await second.grantPermissions(['notifications'],{origin:baseURL});
    const a = await first.newPage();
    await setup(a, account);
    await toggle(a).check();
    await expect(toggle(a)).toBeEnabled();
    await a.getByLabel('Device name').fill('First browser');
    await connectReadyDevice(a);
    await expect(button(a,'Send test')).toBeEnabled({timeout:60000});
    const b = await second.newPage();
    await b.goto('/login');
    await b.locator('#email').fill(account.email);
    await b.locator('#password').fill(account.password);
    await b.locator('button[type=submit]').click();
    await b.getByRole('link',{name:'Open syllabus'}).waitFor();
    await b.goto('/settings#reminders');
    await expect(toggle(b)).toBeChecked();
    await b.getByLabel('Device name').fill('Second browser');
    await connectReadyDevice(b);
    await expect(button(b,'Send test')).toBeEnabled({timeout:60000});
    await expect(b.getByRole('button',{name:/^Disconnect /})).toHaveCount(2);
    const client=qa.client();
    const auth=await client.auth.signInWithPassword({email:account.email,password:account.password});
    expect(!!auth.error).toBe(false);
    // Leave the app about 17 seconds before the scheduler's next minute. Alerts once went unseen after such a short gap.
    const tick = Math.ceil((Date.now() + 18500) / 60000) * 60000;
    await until(tick - 17000);
    await logs[0].page.bringToFront();
    await b.close();
    expect(second.pages().some(p=>p.url().startsWith(baseURL!))).toBe(false);
    const session = await first.newCDPSession(a);
    const {windowId} = await session.send('Browser.getWindowForTarget');
    await session.send('Browser.setWindowBounds',{windowId,bounds:{windowState:'minimized'}});
    if (background.endsWith('frozen')) await session.send('Page.setWebLifecycleState',{state:'frozen'});
    expect((await session.send('Browser.getWindowBounds',{windowId})).bounds.windowState).toBe('minimized');
    const visibility=await a.evaluate(()=>document.visibilityState);
    console.log('First tab visibility',visibility,'Second app tabs closed');
    const due = new Date(tick - 6000).toISOString();
    const insert=await client.from('calendar_events').insert(Array.from({length:tasks},()=>({
      user_id:account.id, title:'Private task text must never appear', event_type:'other',source_entity_type:'task',
      is_all_day:false, timezone:'UTC', reminder_enabled:true, reminder_minutes:0, priority:1,
      start_at:due,client_operation_id:crypto.randomUUID(),
    })));
    expect(insert.error?.code).toBeUndefined();
    console.log('Waiting for',tasks,'scheduled at',due,'idle before the scheduler minute',(tick-Date.now())/1000,'s');
    const times = await Promise.all(logs.map(log => log.expectAlert({
      title:'Study Buddy Hub', body:'Study reminder: open your planner to see what’s due.', tag:'study-buddy-reminder',
    }, 125000)));
    times.forEach((time, i) => console.log(['First browser, ' + background,'Second browser, app tabs closed'][i], time));
    await until(Date.now() + watch * 1000); // Nothing may be sent again.
    expect(logs.map(log => log.displayed().length)).toEqual([1, 1]);
    expect(second.pages().some(p=>p.url().startsWith(baseURL!))).toBe(false);
    expect((await session.send('Browser.getWindowBounds',{windowId})).bounds.windowState).toBe('minimized');
    console.log('Real scheduled reminders on both workers. First window minimized, page visibility',visibility,'second closed.');
    await session.send('Page.setWebLifecycleState',{state:'active'});
    await session.send('Browser.setWindowBounds',{windowId,bounds:{windowState:'normal'}});
    await a.bringToFront();
    const {count} = await client.from('calendar_events').select('id',{count:'exact',head:true}).is('completed_at',null).is('deleted_at',null);
    expect(count).toBe(tasks); // The planner still has every task.
    await a.reload();
    await a.getByRole('button',{name:'Disconnect Second browser'}).click();
    await expect(a.getByRole('button',{name:/^Disconnect /})).toHaveCount(1);
    const reopened=await second.newPage();
    await reopened.goto('/settings');
    await expect(connect(reopened)).toBeVisible();
    await expect.poll(()=>alerts(reopened)).toEqual([]);
    await signOut(a);
  } finally {
    await Promise.allSettled([first.close(),second.close()]);
    await qa.cleanup();
  }
});

test('permission states, failed preference write and retry in QA', async ({page})=>{
  test.skip(!isLocal || !process.env.SBH_TEST_ORIGIN?.endsWith(':4173'), 'Uses only the isolated built QA target.');
  const qa=testAccounts();
  try {
    await page.addInitScript(()=>{
      const mode=localStorage.getItem('qa:notification-mode') || 'default';
      if (mode==='unsupported') {
        Reflect.deleteProperty(window,'PushManager');
        return;
      }
      if (mode==='default') {
        const ready=navigator.serviceWorker.ready;
        const delay=new Promise<void>(done=>window.addEventListener('qa:activate',()=>done(),{once:true}));
        Object.defineProperty(navigator.serviceWorker,'ready',{get:()=>delay.then(()=>ready)});
      }
      let permission=mode;
      Object.defineProperty(Notification,'permission',{configurable:true,get:()=>permission});
      Object.defineProperty(Notification,'requestPermission',{configurable:true,value:async()=>{
        permission='denied';
        localStorage.setItem('qa:notification-mode',permission);
        localStorage.setItem('qa:prompt-count',String(1+Number(localStorage.getItem('qa:prompt-count'))));
        return permission;
      }});
    });
    await setup(page,await qa.create());
    await expect(page.getByText('Preparing notifications on this device…')).toBeVisible();
    await expect(connect(page)).toBeDisabled();
    await page.evaluate(()=>window.dispatchEvent(new Event('qa:activate')));
    await expect(connect(page)).toBeEnabled();
    expect(await page.evaluate(()=>localStorage.getItem('qa:prompt-count'))).toBeNull();
    await connect(page).click();
    await expect(page.getByText(/Notifications are blocked/)).toBeVisible();
    await expect(connect(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(/Notifications are blocked/)).toBeVisible();
    expect(await page.evaluate(()=>localStorage.getItem('qa:prompt-count'))).toBe('1');
    await page.evaluate(()=>localStorage.setItem('qa:notification-mode','unsupported'));
    await page.reload();
    await expect(page.getByText(/cannot receive background reminders/)).toBeVisible();
    await expect(connect(page)).toHaveCount(0);
    const path=api+'/rest/v1/notification_preferences*';
    let failed=0;
    await page.route(path,async route=>{
      if(route.request().method()!=='PATCH') return route.continue();
      failed++;
      await route.fulfill({status:503,json:{message:'synthetic retry'}});
    });
    await toggle(page).click();
    await expect(page.locator('#reminders [role=alert]')).toContainText(/Couldn’t save/);
    expect(failed).toBe(1);
    await expect(toggle(page)).not.toBeChecked();
    await page.unroute(path);
    await toggle(page).check();
    await expect(page.getByText('Reminder preferences saved.')).toBeVisible();
    await page.reload();
    await expect(toggle(page)).toBeChecked();
  } finally { await qa.cleanup(); }
});
