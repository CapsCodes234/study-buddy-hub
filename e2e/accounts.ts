import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';

const project = 'rrvtqzjzzbidkrezqxbr';
const origin = process.env.SBH_TEST_ORIGIN || 'http://127.0.0.1:8080';
const local = /^http:\/\/127\.0\.0\.1:(8080|4173)$/.test(origin);
const hosted = origin === 'https://study-buddy-hub.vercel.app' ||
  (process.env.SBH_VERIFIED_PREVIEW === origin &&
    /^https:\/\/study-buddy(?:-hub)?-[a-z0-9-]+-capscodes234s-projects\.vercel\.app$/.test(origin));
if (!local && (!hosted || process.env.SBH_HOSTED_QA !== project)) throw Error('Unapproved QA origin.');
export const api = local ? 'http://127.0.0.1:55321' : 'https://' + project + '.supabase.co';
export const isLocal = local;

function verifyTarget() {
  if (local) {
    if (!/^project_id = "study-buddy-hub-v1-qa"/m.test(readFileSync('.qa/rehearsal/supabase/config.toml', 'utf8'))) throw Error('Wrong local QA stack.');
  } else if (readFileSync('supabase/.temp/project-ref', 'utf8').trim() !== project || process.env.SBH_HOSTED_QA !== project) {
    throw Error('Unexpected project reference.');
  }
}
function keys() {
  verifyTarget();
  const cli = process.platform === 'win32'
    ? resolve('node_modules/@supabase/cli-windows-x64/bin/supabase.exe')
    : resolve('node_modules/.bin/supabase');
  function get(args: string[]) {
    try { return JSON.parse(execFileSync(cli, [...args, '-o','json'], { encoding:'utf8', stdio:['ignore','pipe','pipe'] })); }
    catch { throw Error('QA configuration unavailable. Check the CLI login and active stack.'); }
  }
  if (local) {
    const s = get(['status','--workdir','.qa/rehearsal']);
    if (s.API_URL !== api || !s.SERVICE_ROLE_KEY || !s.ANON_KEY) throw Error('Verify disposable QA environment.');
    return { admin: s.SERVICE_ROLE_KEY, public: s.ANON_KEY };
  }
  const rows: {name:string; api_key:string;type?:string}[] = get(['projects','api-keys','--project-ref',project,'--reveal']);
  const admin = rows.find(row => row.name === 'service_role')?.api_key;
  const publishable = rows.find(row => row.name === 'anon')?.api_key;
  if (!admin || !publishable) throw Error('Expected project keys missing.');
  return { admin, public: publishable };
}

export function testAccounts() {
  const credentials = keys();
  const options = {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
  const admin = createClient(api,credentials.admin,options);
  const accounts: {id:string; email:string; marker:string; registration?:boolean}[] = [];
  async function register(page: Page) {
    if (!local || new URL(page.url()).origin !== origin) throw Error('Registration tests are local only.');
    verifyTarget();
    const marker = randomUUID();
    const email = 'sbh-v1-qa-' + marker + '@example.com';
    await page.locator('#display-name').fill(marker);
    await page.locator('#email').fill(email);
    await page.locator('#password').fill('Q7a!' + randomUUID());
    const response = page.waitForResponse(r => r.url().startsWith(api + '/auth/v1/signup') && r.request().method() === 'POST');
    await page.locator('button[type=submit]').click();
    const body = await (await response).json();
    const user = body.user ?? body;
    if (!user?.id || user.email !== email || user.user_metadata?.display_name !== marker) throw Error('Registration did not create the expected account.');
    accounts.push({id:user.id,email,marker,registration:true});
    return email;
  }
  async function create() {
    verifyTarget();
    const marker = randomUUID();
    const email = 'sbh-v1-qa-' + marker + '@example.com';
    const password = 'T3!' + randomUUID();
    const result = await admin.auth.admin.createUser({email,password,email_confirm:true,app_metadata:{sbh_qa:marker}});
    if (result.error || !result.data.user) throw Error('Unable to create synthetic account. ' + result.error?.code);
    const id = result.data.user.id;
    accounts.push({id,email,marker});
    return { id,email,password };
  }
  async function cleanup() {
    const failures: string[] = [];
    for (const {id,email,marker,registration} of accounts) {
      verifyTarget();
      const {data:{user}} = await admin.auth.admin.getUserById(id);
      const proof = registration && local ? user?.user_metadata?.display_name : user?.app_metadata?.sbh_qa;
      if (!user || user.email !== email || proof !== marker || email !== 'sbh-v1-qa-' + marker + '@example.com') {
        failures.push('identity mismatch'); continue;
      }
      const {error} = await admin.auth.admin.deleteUser(id);
      const verify = await admin.auth.admin.getUserById(id);
      const rows = await admin.from('profiles').select('user_id').eq('user_id',id);
      if (error || verify.data.user || verify.error?.status !== 404 || rows.error || rows.data.length) {
        failures.push('cleanup ' + (error?.code ?? verify.error?.status));
      }
    }
    if (failures.length) throw Error('QA cleanup needs inspection. ' + failures.join(', '));
    console.log('Verified cleanup of',accounts.length,'synthetic accounts');
  }
  const client = () => createClient(api,credentials.public,options);
  return {create, register, cleanup, client};
}
