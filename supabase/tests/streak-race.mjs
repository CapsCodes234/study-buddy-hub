// Several devices of one student at the same moment. pgTAP can't show this, because it uses one session.
// The exact order of two changes is the subject of achievement-order.mjs.
// Usage: node supabase/tests/streak-race.mjs <local database container> [database]
// It needs a database without accounts, uses made-up ones and removes them at the end.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import test from 'node:test';

const [container, database = 'postgres'] = process.argv.slice(2);
if (!/^supabase_db_[a-z0-9-]+$/.test(container ?? '') || !/^\w+$/.test(database)) throw Error('Name the local database container, for example supabase_db_study-buddy-hub');

/** Runs one script in a session of its own and returns what it prints. A warning means that something wasn't recorded. */
function session(sql, { warnings = false } = {}) {
  return new Promise((resolve, reject) => {
    // Docker can deliver the input in pieces. The session starts when all of it is there, so nothing waits half-way.
    const child = spawn('docker', ['exec', '-i', container, 'sh', '-c',
      'script=$(cat); printf "%s\\n" "$script" | psql -U postgres -d ' + database + ' -qAtX -v ON_ERROR_STOP=1'], { stdio: 'pipe' });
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
/** Another session of this database is doing this. The list shows the sessions of all databases on the server. */
const another = doing => `exists (select from pg_stat_activity where ${doing} and pid <> pg_backend_pid() and datname = current_database())`;
/** Another session has got as far as waiting with this message. */
const waiting = message => another(`state = 'active' and query like '%${message}%'`);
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
    assert.deepEqual([...new Set(all)].sort(), codes, 'the save that reaches an achievement knows it, also if others overlap');
    t.diagnostic(`${twice.length} announced twice`);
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
      // One student for each goal. The first save stays open until the second one is finished.
      const people = goals.map((_, i) => base + i);
      await Promise.all(people.flatMap(n => [
        session(as(n, first) + 'begin;\n' + rate(n, 1) + when(rated(n, 2), `Save 2 of ${n} waited for the first.`) + 'commit;'),
        session(as(n, second) + when(waiting(`Save 2 of ${n} waited`), 'The first save did not start.') + rate(n, 2)),
      ]));
      assert.deepEqual(await Promise.all(people.map(stored)), goals.map(goal => `${goal} days, 2 ratings, streak ${goal}`));
    });
  }
});

students('a save goes on while something about motivation is busy', create(1, { days: 6 }) + create(2, { days: 6 }), async t => {
  await t.test('another device has recorded achievements, but does not finish', async () => {
    const recording = as(1) + 'begin;\n' + rate(1, 1) + 'set constraints all immediate;\n';
    const [, second] = await Promise.all([
      session(recording + when(rated(1, 2), 'The save waited for the achievements.') + 'rollback;'),
      session(as(1) + when(waiting('The save waited for the achievements'), 'Nothing was recorded.') + timed(rate(1, 2)), { warnings: true }),
    ]);
    t.diagnostic(`the save took ${took(second)} ms`);
    assert.ok(took(second) < 5_000, took(second) + ' ms');
    assert.equal(await stored(1), '7 days, 1 ratings, streak 0', 'the first device was undone, and the second could not record');
    await session(as(1) + summary);
    assert.equal(await stored(1), '7 days, 1 ratings, streak 7', 'the next summary makes up for it');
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

// From here on every save is a transaction of its own, as from the app, and nobody has asked for a summary yet.
// Versions before v1.2.6 never ask, and they send no time zone.
const old = n => `set role authenticated;\nselect set_config('request.jwt.claim.sub', '${student(n)}', false) \\g /dev/null\n`;
const versionOf = (table, item) => `(select version from public.${table} where id = '${item}')`;
const change = (n, item, status) => `select 'changed '||(to_json(last_reviewed_at)#>>'{}') from public.set_syllabus_progress('${id(1, n)}',null,'${id(2, n, item)}','${status}',
  (select version from public.user_syllabus_progress where custom_syllabus_node_id = '${id(2, n, item)}' and deleted_at is null));\n`;
const paper = (n, item, columns = '', values = '') => `insert into public.paper_attempts(id,user_id,user_subject_id,client_operation_id,score,max_marks${columns})
  values ('${id(5, n, item)}','${student(n)}','${id(1, n)}',gen_random_uuid(),50,75${values}) returning 'saved '||(to_json(created_at)#>>'{}');\n`;
const removePaper = (n, item) => `select from public.soft_delete_paper_attempt('${id(5, n, item)}',${versionOf('paper_attempts', id(5, n, item))}) \\g /dev/null\n`;
const removeOutcome = (n, item) => `select 'removed '||(to_json(deleted_at)#>>'{}') from public.soft_delete_custom_syllabus_node('${id(2, n, item)}',${versionOf('custom_syllabus_nodes', id(2, n, item))});\n`;
const archive = (n, archived) => `select from public.set_user_subject_archived('${id(1, n)}',${archived},${versionOf('user_subjects', id(1, n))}) \\g /dev/null\n`;
/** Puts these outcomes into one chapter. */
const chapter = (n, ...items) => `insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,node_type,title) values ('${id(4, n)}','${student(n)}','${id(1, n)}','topic','Made up');
update public.custom_syllabus_nodes set parent_id = '${id(4, n)}' where id in (${items.map(item => `'${id(2, n, item)}'`).join()});`;
const times = (out, word = 'saved') => out.split('\n').filter(line => line.startsWith(word + ' ')).map(line => line.slice(word.length + 1));
const achieved = async n => JSON.parse((await session(as(n) + summary)).slice(8)).milestones;
const recorded = n => session(`select coalesce(string_agg(milestone_code,' ' order by milestone_code),'') from public.user_milestones where user_id = '${student(n)}'`);
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const lockMilestones = 'reset role; begin; lock table public.user_milestones in access exclusive mode;\n';
const milestonesLocked = when("exists (select from pg_locks where mode = 'AccessExclusiveLock' and granted and relation = 'public.user_milestones'::regclass)", 'The table was not locked.');

students('an achievement outlasts the records that earned it', range(1, 9).map(n => create(n, { outcomes: n === 3 ? 12 : 3 })).join('') + chapter(2, 1, 2) + chapter(7, 1, 2), async t => {
  await t.test('a confident outcome, reversed before any summary, also in an older version', async () => {
    const [first] = times(await session(old(1) + rate(1, 1) + change(1, 1, 'red')));
    assert.deepEqual(await achieved(1), { 'outcomes:1': first });
    const later = await session(as(1) + change(1, 1, 'green') + summary + change(1, 1, 'amber') + change(1, 1, 'green') + summary);
    assert.deepEqual(JSON.parse(times(later, 'summary').at(-1)).milestones, { 'outcomes:1': first }, 'earning it again changes nothing');
    assert.equal(await recorded(1), 'outcomes:1');
  });
  await t.test('a chapter and a subject, reversed before any summary', async () => {
    const saves = times(await session(old(2) + rate(2, 1) + rate(2, 2) + rate(2, 3) + change(2, 1, 'amber')));
    assert.deepEqual(await achieved(2), { 'outcomes:1': saves[0], ['chapter:' + id(4, 2)]: saves[1], ['subject:' + id(1, 2)]: saves[2] });
  });
  await t.test('several goals passed before the reversals', async () => {
    const saves = times(await session(old(3) + range(1, 11).map(item => rate(3, item)).join('') + range(1, 4).map(item => change(3, item, 'red')).join('')));
    assert.deepEqual(await achieved(3), { 'outcomes:1': saves[0], 'outcomes:10': saves[9] });
  });
  await t.test('marked papers, deleted before any summary', async () => {
    const saves = times(await session(old(4) + range(1, 5).map(item => paper(4, item)).join('') + range(1, 5).map(item => removePaper(4, item)).join('')));
    assert.deepEqual(await achieved(4), { 'papers:1': saves[0], 'papers:5': saves[4] });
  });
  await t.test('a subject that is deleted or archived, or gets another outcome', async () => {
    const all = saves => ({ 'outcomes:1': saves[0], ['subject:' + id(1, 5)]: saves[2] });
    const work = n => range(1, 3).map(item => rate(n, item)).join('');
    const deleted = times(await session(old(5) + work(5) + `select from public.soft_delete_user_subject('${id(1, 5)}',${versionOf('user_subjects', id(1, 5))}) \\g /dev/null\n`));
    assert.deepEqual(await achieved(5), all(deleted));
    const archived = times(await session(old(6) + work(6) + archive(6, true)));
    assert.deepEqual(await achieved(6), { 'outcomes:1': archived[0], ['subject:' + id(1, 6)]: archived[2] });
    const longer = times(await session(old(7) + work(7) + `insert into public.custom_syllabus_nodes(user_id,user_subject_id,parent_id,node_type,title) values ('${student(7)}','${id(1, 7)}','${id(4, 7)}','learning_outcome','New');\n`));
    assert.deepEqual(await achieved(7), { 'outcomes:1': longer[0], ['chapter:' + id(4, 7)]: longer[1], ['subject:' + id(1, 7)]: longer[2] });
  });
  await t.test('the same rating saved again before any summary keeps the first time', async () => {
    const [first] = times(await session(old(8) + rate(8, 1) + change(8, 1, 'green')));
    assert.deepEqual(await achieved(8), { 'outcomes:1': first });
  });
  await t.test('nothing is recorded for work that failed or was undone', async () => {
    assert.match(await session(old(9) + `begin;\n${rate(9, 1)}${change(9, 1, 'red')}rollback;\nselect 'end';`), /end$/);
    assert.deepEqual([await recorded(9), await achieved(9)], ['', {}]);
    // The reversal is undone or refused. The rating stays, and so does what it earns.
    const [first] = times(await session(old(9) + rate(9, 1) + `begin;\n${change(9, 1, 'red')}rollback;`));
    await assert.rejects(session(old(9) + `select from public.set_syllabus_progress('${id(1, 9)}',null,'${id(2, 9, 1)}','red',99);`), /Version conflict/);
    assert.deepEqual(await achieved(9), { 'outcomes:1': first });
  });
});

students('a change to the syllabus is not a study save', range(1, 4).map(n => create(n, { outcomes: 10 })).join('') + chapter(1, 1, 2) + chapter(2, 1, 2), async t => {
  const own = out => { const saves = new Set(times(out)); return Object.entries(JSON.parse(times(out, 'summary').at(-1)).milestones).filter(([, at]) => saves.has(at)).map(([code]) => code); };
  await t.test('deleting the last open outcomes completes the chapter and the subject at that time', async () => {
    const out = await session(as(1) + rate(1, 1) + range(2, 10).map(item => removeOutcome(1, item)).join('') + summary);
    const { milestones } = JSON.parse(times(out, 'summary')[0]), removed = times(out, 'removed');
    assert.deepEqual(milestones, { 'outcomes:1': times(out)[0], ['chapter:' + id(4, 1)]: removed[0], ['subject:' + id(1, 1)]: removed[8] });
    assert.deepEqual(own(out), ['outcomes:1']);
  });
  await t.test('moving the open outcome out of the chapter', async () => {
    const out = await session(as(2) + rate(2, 1) + `select from public.update_custom_syllabus_node_if_version('${id(2, 2, 2)}',${versionOf('custom_syllabus_nodes', id(2, 2, 2))},null,'learning_outcome',null,'Moved',null,0) \\g /dev/null\n` + summary);
    assert.ok(JSON.parse(times(out, 'summary')[0]).milestones['chapter:' + id(4, 2)]);
    assert.deepEqual(own(out), ['outcomes:1']);
  });
  await t.test('restoring an archived subject', async () => {
    const second = id(1, 3, 9), extra = item => id(2, 3, 100 + item);
    await session(`insert into public.user_subjects(id,user_id,catalogue_subject_id) select '${second}','${student(3)}',id from public.catalogue_subjects offset 1 limit 1;
      insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,node_type,title) values ('${extra(1)}','${student(3)}','${second}','learning_outcome','x'),('${extra(2)}','${student(3)}','${second}','learning_outcome','x');`);
    const out = await session(as(3) + range(1, 9).map(item => rate(3, item)).join('') + archive(3, true)
      + rate(3, 1).replace(id(1, 3), second).replace(id(2, 3, 1), extra(1)) + archive(3, false) + summary);
    const { milestones } = JSON.parse(times(out, 'summary')[0]);
    assert.ok(milestones['outcomes:10'] && !milestones['subject:' + second]);
    assert.deepEqual(own(out), ['outcomes:1'], 'the goal of ten was reached by the restored subject');
  });
});

students('two saves that reach a goal together', range(1, 2).map(n => create(n, { outcomes: 10 })).join('') + chapter(1, 9, 10) + chapter(2, 9, 10), async t => {
  for (const [n, end] of [[1, 'commit'], [2, 'rollback']]) {
    await t.test(`the first one ends with a ${end}, then a rating is reversed`, async () => {
      const before = times(await session(old(n) + range(1, 8).map(item => rate(n, item)).join('')));
      const both = await Promise.all([
        session(old(n) + 'begin;\n' + rate(n, 9) + when(rated(n, 10), 'The second save waited for the first.') + end + ';'),
        session(old(n) + when(waiting('The second save waited'), 'The first save did not start.') + rate(n, 10)),
      ]);
      await session(old(n) + change(n, 10, 'red'));
      // Reached by the save that was finished last, although it began first.
      const last = times(both[0])[0];
      assert.deepEqual(await achieved(n), end === 'rollback' ? { 'outcomes:1': before[0] }
        : { 'outcomes:1': before[0], 'outcomes:10': last, ['chapter:' + id(4, n)]: last, ['subject:' + id(1, n)]: last });
    });
  }
});

students('trouble with recording never stops the work', range(1, 4).map(n => create(n)).join(''), async t => {
  // The table of achievements is locked as a whole until the work is done.
  const locked = async (n, work, done, options) => (await Promise.all([
    session(as(n) + lockMilestones + when(done, 'The work waited for the lock to end.') + 'commit;'),
    session(as(n) + milestonesLocked + timed(work), options),
  ]))[1];
  await t.test('a save goes through, and what it earned is recorded later with its time', async () => {
    const out = await locked(1, 'select clock_timestamp() as start \\gset\n' + rate(1, 1), rated(1, 1), { warnings: true });
    t.diagnostic(`the save took ${took(out)} ms`);
    assert.ok(took(out) < 5_000);
    assert.deepEqual(await achieved(1), { 'outcomes:1': await session(`select to_json(last_reviewed_at)#>>'{}' from public.user_syllabus_progress where custom_syllabus_node_id = '${id(2, 1, 1)}'`) });
  });
  await t.test('a reversal goes through, and what was reached before it stays', async () => {
    await session(old(2) + rate(2, 1) + rate(2, 2));
    const red = `exists (select from public.user_syllabus_progress where custom_syllabus_node_id = '${id(2, 2, 2)}' and confidence_status = 'red')`;
    const out = await locked(2, change(2, 2, 'red'), red, { warnings: true });
    t.diagnostic(`the reversal took ${took(out)} ms`);
    assert.ok(took(out) < 5_000);
    assert.deepEqual(Object.keys(await achieved(2)).sort(), ['outcomes:1', 'subject:' + id(1, 2)]);
  });
  await t.test('two changes that need each other’s rows: neither is refused', async () => {
    // The reversal holds the rating and then has to record. The deletion wants the rating. If it held something that
    // recording needs, PostgreSQL would end one of the two after a second.
    await session(old(3) + rate(3, 1) + rate(3, 2));
    const sql = `select from public.soft_delete_user_subject('${id(1, 3)}',${versionOf('user_subjects', id(1, 3))}) \\g /dev/null\n`;
    const [, second] = await Promise.all([
      session(old(3) + `reset role; begin; select from public.user_syllabus_progress where custom_syllabus_node_id = '${id(2, 3, 2)}' for update \\g /dev/null\n` + when(another("wait_event_type = 'Lock' and query like '%soft_delete_user_subject%'"), 'Nobody waited.') + quiet(change(3, 2, 'red')) + 'commit;', { warnings: true }),
      session(old(3) + when(waiting('Nobody waited'), 'The reversal did not start.') + timed(sql)),
    ]);
    t.diagnostic(`the deletion took ${took(second)} ms`);
    assert.deepEqual(Object.keys(await achieved(3)).sort(), ['outcomes:1', 'subject:' + id(1, 3)]);
  });
});

students('the time of a paper is the server’s', create(1), async t => {
  await t.test('whatever the client sends, and its own date stays', async () => {
    const out = await session('select \'start \'||(to_json(now())#>>\'{}\');\n' + old(1) + paper(1, 1, ',created_at,attempt_date', ",'2001-01-01','2024-05-06'") + paper(1, 2, ',created_at', ",'2099-01-01'") + 'select \'end \'||(to_json(clock_timestamp())#>>\'{}\');');
    const saves = times(out);
    assert.ok(times(out, 'start')[0] < saves[0] && saves[0] < saves[1] && saves[1] < times(out, 'end')[0], out);
    assert.deepEqual(await achieved(1), { 'papers:1': saves[0] });
    assert.equal(await session(`select attempt_date from public.paper_attempts where id = '${id(5, 1, 1)}'`), '2024-05-06');
  });
  await t.test('a restored backup keeps its times', async () => {
    assert.match(await session(paper(1, 3, ',created_at', ",'2025-01-01 00:00:00+00'")), /^saved 2025-01-01/);
  });
});
