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

const id = (kind, n, item = 0) => `${kind}0000000-0000-4000-9000-0000${String(n).padStart(4, '0')}${String(item).padStart(4, '0')}`;
const student = n => id(0, n);
/** The student, with outcomes to rate, a task and earlier study days up to yesterday in this zone. */
const create = (n, { outcomes = 2, days = 0, tasks = 0, zone = 'UTC' } = {}) => `
insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values ('${student(n)}','streak-race${n}@example.test','authenticated','authenticated','{"provider":"email","providers":["email"]}','{}',now(),now());
insert into public.user_subjects(id,user_id,catalogue_subject_id) select '${id(1, n)}','${student(n)}',id from public.catalogue_subjects limit 1;
insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,node_type,title)
select ('${id(2, n).slice(0, -4)}'||lpad(i::text,4,'0'))::uuid,'${student(n)}','${id(1, n)}','learning_outcome','Made up' from generate_series(1,${outcomes}) i;
insert into public.calendar_events(id,user_id,event_type,source_entity_type,title,start_at)
select ('${id(3, n).slice(0, -4)}'||lpad(i::text,4,'0'))::uuid,'${student(n)}','other','task','Made up',now() from generate_series(1,${tasks}) i;
insert into public.activity_events(user_id,event_type,study_date,occurred_at)
select '${student(n)}','study_day',(now() at time zone '${zone}')::date-i,now()-i*interval '1 day' from generate_series(1,${days}) i;`;
const as = (n, zone = 'UTC') => `set statement_timeout = '30s'; set role authenticated;
select set_config('request.jwt.claim.sub', '${student(n)}', false), set_config('request.headers', '{"x-time-zone":"${zone}"}', false) \\g /dev/null\n`;
const rate = (n, item, status = 'green') => `select 'saved '||(to_json(last_reviewed_at)#>>'{}') from public.set_syllabus_progress('${id(1, n)}',null,'${id(2, n, item)}','${status}');\n`;
const summary = "select 'summary '||public.study_summary()::text;\n";
const quiet = sql => sql.replace(/;\n$/, ' \\g /dev/null\n');
/** Goes on as soon as another session has got this far. If that one waits for this one, neither would, and the test fails. */
const when = (condition, otherwise) => `reset role; do $$ begin
  for i in 1..1000 loop
    -- Without this, the list of sessions stays as it was at the first look.
    perform pg_stat_clear_snapshot();
    if ${condition} then return; end if;
    perform pg_sleep(0.02);
  end loop;
  raise exception '${otherwise}';
end $$; set role authenticated;\n`;
/** Another session has got as far as waiting with this message. */
const waiting = message => `exists (select from pg_stat_activity where state = 'active' and query like '%${message}%' and pid <> pg_backend_pid())`;
const rated = (n, item) => `exists (select from public.user_syllabus_progress where custom_syllabus_node_id = '${id(2, n, item)}')`;
const timed = sql => `select clock_timestamp() as start \\gset\n${quiet(sql)}select 'took '||round(extract(epoch from clock_timestamp() - :'start') * 1000);\n`;
const took = out => Number(/^took (\d+)$/m.exec(out)[1]);

/** What the app of one device would announce: achievements that carry the time of a save it finished before it asked. */
function announced(out) {
  let own = new Set();
  return out.split('\n').flatMap(line => {
    if (line.startsWith('saved ')) own.add(line.slice(6));
    if (!line.startsWith('summary ')) return [];
    const news = Object.entries(JSON.parse(line.slice(8)).milestones).filter(([, at]) => own.has(at)).map(([code]) => code);
    own = new Set();
    return news;
  });
}
/** Distinct study days, ratings and the highest streak achievement. */
const stored = n => session(`select (select count(distinct study_date) from public.activity_events where user_id='${student(n)}')||' days, '||
  (select count(*) from public.user_syllabus_progress where user_id='${student(n)}')||' ratings, streak '||
  (select coalesce(max(substr(milestone_code,8)::integer),0) from public.user_milestones where user_id='${student(n)}' and milestone_code like 'streak:%');`);

/** Runs a test with these students in a database that holds nobody else. */
const students = (name, setup, body) => test(name, { timeout: 120_000 }, async t => {
  assert.equal(await session('select count(*) from auth.users'), '0', 'This database holds accounts, so nothing was changed.');
  try {
    await session(setup);
    await body(t);
  } finally {
    await session("delete from auth.users where email like 'streak-race%@example.test'");
  }
});

const devices = 8;
const outcomes = 25;
students('one student on several devices at once', create(1, { outcomes: devices * outcomes, tasks: devices, days: 6 }), async t => {
  // All devices wait for the same moment, so that their first saves really overlap.
  const together = "select pg_sleep_until(date_trunc('second', now()) + interval '2 seconds') \\g /dev/null\n";
  const work = device => as(1) + together + `select 'saved '||(to_json(completed_at)#>>'{}') from public.set_planner_completion('${id(3, 1, device)}',1,true);
insert into public.paper_attempts(user_id,user_subject_id,client_operation_id,score,max_marks)
values ('${student(1)}','${id(1, 1)}',gen_random_uuid(),50,75) returning 'saved '||(to_json(created_at)#>>'{}');\n` +
    Array.from({ length: outcomes }, (_, i) => rate(1, (device - 1) * outcomes + i + 1) + summary).join('');
  const looking = as(1) + together + Array.from({ length: 60 }, () => quiet(summary) + 'select pg_sleep(0.05) \\g /dev/null\n').join('');
  const [answers] = await Promise.all([Promise.all(Array.from({ length: devices }, (_, i) => session(work(i + 1)))), session(looking), session(looking)]);
  const saves = answers.flatMap(out => out.split('\n')).filter(line => line.startsWith('saved ')).map(line => line.slice(6));
  const { current, total, days, milestones } = JSON.parse((await session(as(1) + summary)).slice(8));
  const codes = ['outcomes:1', 'outcomes:10', 'outcomes:25', 'outcomes:50', 'outcomes:100', 'papers:1', 'papers:5', 'streak:7', 'subject:' + id(1, 1)].sort();

  await t.test('all work is saved', async () => {
    assert.equal(await session(`select (select count(*) from public.user_syllabus_progress) || ' ' || (select count(*) from public.paper_attempts) || ' ' ||
      (select count(*) from public.calendar_events where completed_at is not null)`), `${devices * outcomes} ${devices} ${devices}`);
  });
  await t.test('it makes one study day', () => {
    // Fails if midnight in UTC passes during the few seconds of this test. Then run it again.
    assert.deepEqual([current, total, days.length], [7, 7, 7]);
  });
  await t.test('every achievement is stored once, with the time of a save', () => {
    assert.deepEqual(Object.keys(milestones).sort(), codes);
    Object.entries(milestones).forEach(([code, at]) => assert.ok(saves.includes(at), code + ' has the time of no save: ' + at));
  });
  await t.test('and announced by one device, unless two saved in the same microsecond', () => {
    // That happens here now and then, because all devices start together. Nothing tells such saves apart.
    const all = answers.flatMap(announced), twice = all.filter((code, i) => all.indexOf(code) !== i);
    const single = at => saves.indexOf(at) === saves.lastIndexOf(at);
    assert.deepEqual(twice.filter(code => single(milestones[code])), [], 'announced twice, although one save alone has its time');
    t.diagnostic(`${new Set(all).size} of ${codes.length} announced, ${twice.length} of them twice. Saves of two devices that overlap can leave one without a message.`);
  });
});

students('two devices that both save', create(1) + create(2), async t => {
  // The first save earns the achievement. The devices ask in one order, then in the other.
  for (const [n, order] of [[1, 'the one that earned it asks first'], [2, 'the other one asks first']]) {
    await t.test(order, async () => {
      const first = as(n) + rate(n, 1) + (n === 2 ? when(`exists (select from public.user_milestones where user_id = '${student(n)}')`, 'The other device did not ask.') : '') + summary;
      const other = as(n) + when(rated(n, 1) + (n === 1 ? ` and exists (select from public.user_milestones where user_id = '${student(n)}')` : ''), 'The first device did not save.') + rate(n, 2) + summary;
      const [mine, theirs] = await Promise.all([session(first), session(other)]);
      assert.deepEqual([announced(mine), announced(theirs)], [['outcomes:1'], ['subject:' + id(1, n)]]);
    });
  }
});

students('two saves on the same date', create(1) + create(2), async t => {
  for (const [n, end, left] of [[1, 'commit', '1 days, 2 ratings, streak 0'], [2, 'rollback', '1 days, 1 ratings, streak 0']]) {
    await t.test('the first one ends with a ' + end, async () => {
      // It stays open until the second one is finished. So the second one can't have waited for it.
      const [, second] = await Promise.all([
        session(as(n) + 'begin;\n' + rate(n, 1) + when(rated(n, 2), 'The second save waited for the first.') + end + ';'),
        session(as(n) + when(waiting('The second save waited'), 'The first save did not start.') + timed(rate(n, 2))),
      ]);
      t.diagnostic(`the second save took ${took(second)} ms`);
      assert.equal(await stored(n), left);
    });
  }
});

// Two devices save on two neighbouring dates, and neither sees the other's date yet. That happens around midnight
// and between time zones. The zones are chosen so that their dates differ by one day now.
const [earlier, later] = new Date().getUTCHours() >= 10 ? ['UTC', 'Pacific/Kiritimati'] : ['Etc/GMT+12', 'UTC'];
const goals = [7, 14, 30, 60, 100];
students('neighbouring dates at the same moment', Array.from({ length: 10 }, (_, i) => create(i + 1, { days: goals[i % 5] - 2, zone: earlier })).join(''), async t => {
  for (const [name, base, first, second] of [['the earlier date first', 1, earlier, later], ['the later date first', 6, later, earlier]]) {
    await t.test(name, async () => {
      // One student for each goal. The first saves stay open until all of the second ones are finished.
      const people = goals.map((_, i) => base + i);
      await Promise.all([
        session('begin;\n' + people.map(n => as(n, first) + rate(n, 1)).join('') + when(people.map(n => rated(n, 2)).join(' and '), 'The second save waited for the first.')
          + 'commit;\n' + people.map(n => as(n, first) + summary).join('')),
        session(as(base, second) + when(waiting('The second save waited'), 'The first save did not start.') + people.map(n => as(n, second) + rate(n, 2) + summary).join('')),
      ]);
      assert.deepEqual(await Promise.all(people.map(stored)), goals.map(goal => `${goal} days, 2 ratings, streak ${goal}`));
    });
  }
});

students('a save goes on while something about motivation is busy', create(1, { days: 6 }) + create(2, { days: 6 }), async t => {
  await t.test('another device is recording achievements', async () => {
    const recording = as(1) + rate(1, 1) + 'begin;\n' + summary;
    const [, second] = await Promise.all([
      session(recording + when(rated(1, 2), 'The save waited for the achievements.') + 'rollback;'),
      session(as(1) + when(waiting('The save waited for the achievements'), 'Nothing was recorded.') + timed(rate(1, 2)) + summary),
    ]);
    t.diagnostic(`the save took ${took(second)} ms`);
    // What the first device recorded was undone. The second one asked at that moment and recorded it itself.
    assert.equal(await stored(1), '7 days, 2 ratings, streak 7');
  });
  await t.test('the table of study days is locked as a whole', async () => {
    const [, second] = await Promise.all([
      session(as(2) + 'reset role; begin; lock table public.activity_events in access exclusive mode;\n' + when(rated(2, 1), 'The save waited for the lock to end.') + 'commit;'),
      session(as(2) + when(`exists (select from pg_locks where mode = 'AccessExclusiveLock' and granted and relation = 'public.activity_events'::regclass)`, 'The table was not locked.') + timed(rate(2, 1)), { warnings: true }),
    ]);
    // Its own limit is one second. How long the whole save takes depends on the computer, so this only rules out the limit of 8 seconds.
    t.diagnostic(`the save took ${took(second)} ms and lost its day`);
    assert.ok(took(second) < 5_000, took(second) + ' ms');
    assert.equal(await stored(2), '6 days, 1 ratings, streak 0');
    await session(as(2) + rate(2, 2) + summary);
    assert.equal(await stored(2), '7 days, 2 ratings, streak 7', 'the next save on that day adds it');
  });
});
