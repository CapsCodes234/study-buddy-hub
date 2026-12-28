// Several devices of one student at the same moment. pgTAP can't show this, because it uses one session.
// Usage: node supabase/tests/streak-race.mjs <local database container>
// It needs a database without accounts, uses made-up ones and removes them at the end.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import test from 'node:test';

const container = process.argv[2];
if (!/^supabase_db_[a-z0-9-]+$/.test(container ?? '')) throw Error('Name the local database container, for example supabase_db_study-buddy-hub');

/** Runs one script in a session of its own and returns what it prints. A warning means that something wasn't recorded. */
function session(sql, { warnings = false } = {}) {
  return new Promise((resolve, reject) => {
    // Docker can deliver the input in pieces. The session starts when all of it is there, so nothing waits half-way.
    const child = spawn('docker', ['exec', '-i', container, 'sh', '-c',
      'script=$(cat); printf "%s\\n" "$script" | psql -U postgres -d postgres -qAtX -v ON_ERROR_STOP=1'], { stdio: 'pipe' });
    let out = '', problem = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { out += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { problem += chunk; });
    child.on('close', code => code || (!warnings && /WARNING/.test(problem)) ? reject(Error(problem)) : resolve(out.trim()));
    child.stdin.end(sql);
  });
}

const devices = 8;
const outcomes = 25;
const student = '00000000-0000-4000-9000-000000000001';
const subject = '10000000-0000-4000-9000-000000000001';
const node = (device, item) => `20000000-0000-4000-9000-0000${String(device).padStart(4, '0')}${String(item).padStart(4, '0')}`;
const task = device => `30000000-0000-4000-9000-${String(device).padStart(12, '0')}`;
const as = who => `set statement_timeout = '30s'; set role authenticated; select set_config('request.jwt.claim.sub', '${who}', false) \\g /dev/null\n`;
const signedIn = as(student);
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

/** What a device asks for after its own save. A device that only looks on asks for nothing. */
const wanted = ['streak:7', 'papers:1', 'papers:5', 'outcomes:1', 'outcomes:10', 'outcomes:25', 'outcomes:50', 'outcomes:100', 'subject:' + subject].join();
const take = (codes, device) => `select public.take_milestones('{${codes}}', '60000000-0000-4000-9000-${String(device).padStart(12, '0')}')->>'fresh';`;
const watch = device => signedIn + together + Array.from({ length: 60 }, () => take('', device) + '\nselect pg_sleep(0.05) \\g /dev/null').join('\n');

/** One device: finishes a task, saves a paper, rates outcomes, and collects achievements after each rating. */
function work(device) {
  const lines = [`select public.set_planner_completion('${task(device)}',1,true) \\g /dev/null`,
    `insert into public.paper_attempts(user_id,user_subject_id,client_operation_id,score,max_marks) values ('${student}','${subject}',gen_random_uuid(),50,75);`];
  for (let item = 1; item <= outcomes; item++) {
    lines.push(`select public.set_syllabus_progress('${subject}',null,'${node(device, item)}','green') \\g /dev/null`,
      take(wanted, device), "select public.study_summary('UTC') \\g /dev/null");
  }
  return signedIn + together + lines.join('\n');
}

test('one student on several devices at once', { timeout: 120_000 }, async t => {
  assert.equal(await session('select count(*) from auth.users'), '0', 'This database holds accounts, so nothing was changed.');
  try {
    await session(setup);
    // A device that asks again gets its own answer again, so each device is counted once.
    const given = async scripts => (await Promise.all(scripts.map(script => session(script)))).flatMap(out => [...new Set(out.split('\n').flatMap(line => JSON.parse(line)))]);
    const [collected, seen] = await Promise.all([
      given(Array.from({ length: devices }, (_, i) => work(i + 1))),
      given([watch(101), watch(102)]),
    ]);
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
    await t.test('devices that only look on take nothing', () => assert.deepEqual(seen, []));
    await t.test('every achievement is stored once and given to one device that saved', () => {
      assert.deepEqual(stored.sort(), ['outcomes:1', 'outcomes:10', 'outcomes:25', 'outcomes:50', 'outcomes:100', 'papers:1', 'papers:5',
        'streak:7', 'subject:' + subject].sort());
      assert.deepEqual(collected.sort(), stored);
    });
  } finally {
    await session(`delete from auth.users where id = '${student}'`);
  }
});

// Two devices save on two neighbouring dates, and neither sees the other's date yet. That happens around midnight
// and between time zones. The zones are chosen so that their dates differ by one day now.
const ahead = new Date().getUTCHours() >= 10;
const [earlier, later] = ahead ? ['UTC', 'Pacific/Kiritimati'] : ['Etc/GMT+12', 'UTC'];
const person = n => '00000000-0000-4000-9000-0000000001' + String(n).padStart(2, '0');
const own = (kind, n, item = 0) => `${kind}0000000-0000-4000-9000-000000${item}001${String(n).padStart(2, '0')}`;
const rate = (n, item) => `select public.set_syllabus_progress('${own(1, n)}',null,'${own(2, n, item)}','red') \\g /dev/null\n`;
const people = (from, to, days) => `
insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select ('00000000-0000-4000-9000-0000000001'||lpad(n::text,2,'0'))::uuid,'streak-race'||n||'@example.test','authenticated','authenticated','{"provider":"email","providers":["email"]}','{}',now(),now() from generate_series(${from},${to}) n;
${Array.from({ length: to - from + 1 }, (_, i) => `insert into public.user_subjects(id,user_id,catalogue_subject_id) select '${own(1, from + i)}','${person(from + i)}',id from public.catalogue_subjects limit 1;
insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,node_type,title) select id::uuid,'${person(from + i)}','${own(1, from + i)}','learning_outcome','Made up' from unnest(array['${own(2, from + i, 1)}','${own(2, from + i, 2)}']) id;
insert into public.activity_events(user_id,event_type,study_date) select '${person(from + i)}','study_day',private.study_date('${earlier}')-d from generate_series(1,${days(from + i)}) d;`).join('\n')}`;
/** Waits until a save of this student holds the lock, or waits for it. */
const until = (n, granted) => `do $$ begin
  for i in 1..500 loop
    if exists (select from pg_locks where locktype = 'advisory' and granted = ${granted}
      and ((classid::bigint << 32) | objid::bigint) = hashtextextended('study-streaks:${person(n)}', 0)) then return; end if;
    perform pg_sleep(0.02);
  end loop;
  raise exception 'The saves did not overlap.';
end $$;\n`;
/** The second save starts while the first is still open. The first closes once the second waits for it, or `open` seconds later. */
const pair = (n, first, second, open = 0) => Promise.all([
  session(as(person(n)) + `select public.study_summary('${first}') \\g /dev/null\nbegin;\n${rate(n, 1)}${until(n, false)}select pg_sleep(${open}) \\g /dev/null\ncommit;`),
  session(as(person(n)) + until(n, true) + `select public.study_summary('${second}') \\g /dev/null\nselect clock_timestamp() as start \\gset\n${rate(n, 2)}select extract(epoch from clock_timestamp() - :'start');`, { warnings: true }),
]);
/** The study days and the highest streak of each of these students. */
const results = async (...people) => (await session(people.map(n => `select (select count(*) from public.activity_events where user_id='${person(n)}')||' '||
  (select coalesce(max(substr(milestone_code,8)::integer),0) from public.user_milestones where user_id='${person(n)}' and milestone_code like 'streak:%');`).join('\n'))).split('\n');

test('neighbouring dates at the same moment', { timeout: 120_000 }, async t => {
  assert.equal(await session('select count(*) from auth.users'), '0', 'This database holds accounts, so nothing was changed.');
  const goals = [7, 14, 30, 60, 100];
  try {
    await session(people(1, 11, n => goals[(n - 1) % 5] - 2));
    for (const [name, base, first, second] of [['the earlier date first', 1, earlier, later], ['the later date first', 6, later, earlier]]) {
      await t.test(name, async () => {
        await Promise.all(goals.map((_, i) => pair(base + i, first, second)));
        assert.deepEqual(await results(...goals.map((_, i) => base + i)), goals.map(goal => goal + ' ' + goal));
      });
    }
    await t.test('a save never waits long, keeps its day, and the streak follows', async () => {
      const [, waited] = await pair(11, earlier, later, 5);
      assert.ok(Number(waited) < 3.5, 'waited ' + waited + ' s');
      assert.deepEqual(await results(11), ['7 0']);
      await session(as(person(11)) + take('', 1));
      assert.deepEqual(await results(11), ['7 7']);
    });
  } finally {
    await session("delete from auth.users where email like 'streak-race%@example.test'");
  }
});
