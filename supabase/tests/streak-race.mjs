// Several devices of one student at the same moment. pgTAP can't show this, because it uses one session.
// Usage: node supabase/tests/streak-race.mjs <local database container>
// It needs a database without accounts, uses made-up ones and removes them at the end.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import test from 'node:test';

const container = process.argv[2];
if (!/^supabase_db_[a-z0-9-]+$/.test(container ?? '')) throw Error('Name the local database container, for example supabase_db_study-buddy-hub');

/** Runs one script in a session of its own and returns what it prints. */
function session(sql) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-qAtX', '-v', 'ON_ERROR_STOP=1'], { stdio: 'pipe' });
    let out = '', problem = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { out += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { problem += chunk; });
    child.on('close', code => code || /WARNING/.test(problem) ? reject(Error(problem)) : resolve(out.trim()));
    child.stdin.end(sql);
  });
}

const devices = 8;
const outcomes = 25;
const student = '00000000-0000-4000-9000-000000000001';
const subject = '10000000-0000-4000-9000-000000000001';
const node = (device, item) => `20000000-0000-4000-9000-0000${String(device).padStart(4, '0')}${String(item).padStart(4, '0')}`;
const task = device => `30000000-0000-4000-9000-${String(device).padStart(12, '0')}`;
const signedIn = `set statement_timeout = '30s'; set role authenticated; select set_config('request.jwt.claim.sub', '${student}', false) \\g /dev/null\n`;
// All devices wait for the same moment, so that their first saves really overlap.
const together = "select pg_sleep_until(date_trunc('second', now()) + interval '2 seconds') \\g /dev/null\n";

const setup = `
insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values ('${student}','streak-race@example.test','authenticated','authenticated','{"provider":"email","providers":["email"]}','{}',now(),now());
insert into public.user_subjects(id,user_id,catalogue_subject_id) select '${subject}','${student}',id from public.catalogue_subjects limit 1;
insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,node_type,title)
select ('20000000-0000-4000-9000-0000'||lpad(d::text,4,'0')||lpad(n::text,4,'0'))::uuid,'${student}','${subject}','learning_outcome','Made up '||d||' '||n
from generate_series(1,${devices}) d, generate_series(1,${outcomes}) n;
insert into public.calendar_events(id,user_id,event_type,source_entity_type,title,start_at)
select ('30000000-0000-4000-9000-'||lpad(d::text,12,'0'))::uuid,'${student}','other','task','Made up',now() from generate_series(1,${devices}) d;
-- Six days up to yesterday, so today's work completes a week.
insert into public.activity_events(user_id,event_type,study_date) select '${student}','study_day',private.study_date('UTC')-n from generate_series(1,6) n;`;

/** One device: finishes a task, saves a paper, rates outcomes, and collects achievements after each rating. */
function work(device) {
  const lines = [`select public.set_planner_completion('${task(device)}',1,true) \\g /dev/null`,
    `insert into public.paper_attempts(user_id,user_subject_id,client_operation_id,score,max_marks) values ('${student}','${subject}',gen_random_uuid(),50,75);`];
  for (let item = 1; item <= outcomes; item++) {
    lines.push(`select public.set_syllabus_progress('${subject}',null,'${node(device, item)}','green') \\g /dev/null`,
      "select public.take_milestones()->>'fresh';", "select public.study_summary('UTC') \\g /dev/null");
  }
  return signedIn + together + lines.join('\n');
}

test('one student on several devices at once', { timeout: 120_000 }, async t => {
  assert.equal(await session('select count(*) from auth.users'), '0', 'This database holds accounts, so nothing was changed.');
  try {
    await session(setup);
    await session(signedIn + 'select public.take_milestones()');
    const collected = (await Promise.all(Array.from({ length: devices }, (_, i) => session(work(i + 1)))))
      .flatMap(out => out.split('\n').flatMap(line => JSON.parse(line)));
    const stored = (await session("select milestone_code from public.user_milestones where milestone_code <> 'start' order by 1")).split('\n');

    await t.test('all work is saved', async () => {
      assert.equal(await session(`select (select count(*) from public.user_syllabus_progress) || ' ' || (select count(*) from public.paper_attempts) || ' ' ||
        (select count(*) from public.calendar_events where completed_at is not null)`), `${devices * outcomes} ${devices} ${devices}`);
    });
    await t.test('it makes one study day', async () => {
      // Fails if midnight in UTC passes during the few seconds of this test. Then run it again.
      assert.equal(await session("select count(*) from public.activity_events where study_date >= private.study_date('UTC')"), '1');
      assert.equal(await session(signedIn + "select public.study_summary('UTC')->>'current'"), '7');
    });
    await t.test('every achievement is stored once and given to one device', () => {
      assert.deepEqual(stored.sort(), ['outcomes:1', 'outcomes:10', 'outcomes:25', 'outcomes:50', 'outcomes:100', 'papers:1', 'papers:5',
        'streak:7', 'subject:' + subject].sort());
      assert.deepEqual(collected.sort(), stored);
    });
  } finally {
    await session(`delete from auth.users where id = '${student}'`);
  }
});
