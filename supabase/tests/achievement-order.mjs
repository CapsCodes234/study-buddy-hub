// Changes of one student that overlap on several devices. Whatever their order, the recorded achievements have to be those of a
// reference model that replays the committed changes one after the other.
// Usage: node supabase/tests/achievement-order.mjs <local database container> [database]
// It needs a database without accounts, uses made-up ones and removes them at the end.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';
import { account, addOutcomes, addPaper, archive, changePaper, chapter, devices, expected, lastStep, moveNode, outcome, pause, range, rate, reached, recorded,
  removeNode, removePaper, removeRating, removeSubject, renameNode, startLog, stopLog, student, subject, waits, waitsForAccount } from './devices.mjs';

const all = await devices('phone', 'laptop', 'tablet', 'watch', 'console', 'observer');
const [phone, laptop, tablet, , , observer] = all;
assert.equal(await observer.run('select count(*) from auth.users;'), '0', 'This database holds accounts, so nothing was changed.');
await observer.run(stopLog);
await observer.run(startLog);
after(async () => { try { await observer.run(stopLog); } finally { all.forEach(device => device.close()); } });

const summary = 'select public.study_summary();';
const outcomesOf = goal => `outcomes:${goal}`, theChapter = (n, item) => 'chapter:' + chapter(n, item), theSubject = (n, item) => 'subject:' + subject(n, item);
const own = (list, device) => Object.keys(list).filter(code => device.saves.includes(list[code])).sort();

/** The list equals the model, the case shows what it is meant to show, and a summary has nothing to add. */
async function matches(n, wanted = {}) {
  const list = await recorded(observer, n);
  assert.deepEqual(list, await expected(observer, n));
  for (const [code, time] of Object.entries(wanted)) assert.equal(list[code], time, code);
  await tablet.signIn(n, 'UTC');
  assert.deepEqual(JSON.parse(await tablet.run(summary)).milestones, list);
  return list;
}

let last = 0;
/** One case with a new student. The phone runs a version before v1.2.6, the laptop the present one. Nobody asks for a summary before the end. */
const scene = (t, name, { green = [], ...records }, body) => t.test(name, async () => {
  const n = ++last;
  try {
    await observer.run(account(n, records));
    await tablet.signIn(n);
    for (const item of green) await tablet.run(rate(n, item));
    await phone.signIn(n);
    await laptop.signIn(n, 'UTC');
    all.forEach(device => { device.saves = []; });
    await body(n);
  } finally {
    await Promise.all(all.map(device => device.leave()));
    await Promise.all(all.map(device => device.maintain()));
    await observer.run(`delete from auth.users where id = '${student(n)}'; delete from test_order.log;`);
  }
});
/** Two changes that overlap: they start in one order and are committed in this or the other one. */
const orders = [[0, 1], [1, 0]].flatMap(start => [[0, 1], [1, 0]].map(commit => ({ start, commit })));
async function overlap({ start, commit }, ...changes) {
  const times = [];
  for (const i of start) { const [device, sql, kind = 'study'] = changes[i]; await device.run('begin;'); times[i] = await device[kind](sql); }
  for (const i of commit) await changes[i][0].run('commit;');
  return times;
}
const change = 'run';
const words = (names, { start, commit }) => `${names[start[0]]} starts first, ${names[commit[0]]} is saved first`;

const ten = { outcomes: range(1, 10), chapters: { 1: [9, 10] } };

test('a rating that reaches goals, while another one is reversed', { timeout: 120_000 }, async t => {
  for (const order of orders) await scene(t, words(['the rating', 'the reversal'], order), { ...ten, green: range(1, 9) }, async n => {
    const [rated] = await overlap(order, [phone, rate(n, 10)], [laptop, rate(n, 1, 'red')]);
    // The committed records held ten confident outcomes only if the rating came first.
    const reachedTen = order.commit[0] === 0 ? rated : undefined;
    await matches(n, { [outcomesOf(10)]: reachedTen, [theSubject(n)]: reachedTen, [theChapter(n, 1)]: rated });
  });
  for (const first of ['rating', 'reversal']) await scene(t, `the ${first} is at its last step, the other one has to wait for it`, { ...ten, green: range(1, 9) }, async n => {
    const [one, other] = first === 'rating' ? [[phone, rate(n, 10)], [laptop, rate(n, 1, 'red')]] : [[laptop, rate(n, 1, 'red')], [phone, rate(n, 10)]];
    await one[0].run('begin;');
    const time = await one[0].study(one[1]);
    await one[0].run(lastStep);
    const second = other[0].study(other[1]);
    await waits(observer, other[0]);
    await one[0].run('commit;');
    await second;
    await matches(n, { [outcomesOf(10)]: first === 'rating' ? time : undefined, [theSubject(n)]: first === 'rating' ? time : undefined });
  });
});

test('what waits for the last step of another change, and what does not', { timeout: 120_000 }, async t => {
  const records = { outcomes: [1, 2, 3, 101, 201], chapters: { 1: [1, 2] } }, today = { ...records, green: [1, 2] };
  const task = n => `30000000-0000-4000-9000-0000${String(n).padStart(4, '0')}0001`;
  const addTask = n => observer.run(`insert into public.calendar_events(id,user_id,event_type,source_entity_type,title,start_at) values ('${task(n)}','${student(n)}','other','task','Made up',now());`);
  const prepare = sql => n => tablet.run(sql(n));
  // Everything that can add to or take away from an achievement.
  const counts = {
    'a first confident rating': [today, n => rate(n, 3)],
    'a rating that becomes confident': [today, n => rate(n, 3), prepare(n => rate(n, 3, 'red'))],
    'a reversal': [today, n => rate(n, 1, 'red')],
    'a removed rating': [today, n => removeRating(n, 1)],
    'the first save on a date': [records, n => rate(n, 3, 'red')],
    'the first finished task on a date': [records, n => `select from public.set_planner_completion('${task(n)}',1,true);`, addTask],
    'a new paper': [today, n => addPaper(n, 1)],
    'a deleted paper': [today, n => removePaper(n, 1), prepare(n => addPaper(n, 1))],
    'a new outcome': [today, n => addOutcomes(n, [4], chapter(n, 1))],
    'a deleted outcome': [today, n => removeNode(n, outcome(n, 3))],
    'a moved outcome': [today, n => moveNode(n, outcome(n, 3), chapter(n, 1))],
    'a deleted chapter': [today, n => removeNode(n, chapter(n, 1))],
    'an archived subject': [today, n => archive(n, 1, true)],
    'a restored subject': [today, n => archive(n, 201, false), prepare(n => archive(n, 201, true))],
    'a deleted subject': [today, n => removeSubject(n, 1)],
  };
  // Everything else goes through at once.
  const free = {
    'a rating that was not and does not become confident': [today, n => rate(n, 3, 'amber'), prepare(n => rate(n, 3, 'red'))],
    'a note': [today, n => `select from public.set_syllabus_note('${subject(n)}',null,'${outcome(n, 1)}','Made up');`],
    'a new name for an outcome': [today, n => renameNode(n, outcome(n, 1))],
    'a new name for a chapter': [today, n => renameNode(n, chapter(n, 1))],
    'an empty chapter': [today, n => `insert into public.custom_syllabus_nodes(user_id,user_subject_id,node_type,title) values ('${student(n)}','${subject(n)}','topic','Made up');`],
    'the score of a paper': [today, n => changePaper(n, 1), prepare(n => addPaper(n, 1))],
    'a summary': [today, () => summary],
  };
  for (const [name, [state, sql, before]] of [...Object.entries(counts), ...Object.entries(free)]) await scene(t, name, state, async n => {
    await before?.(n);
    await phone.run('begin;');
    await phone.study(rate(n, 101));
    await phone.run(lastStep);
    const other = laptop.run(sql(n));
    if (name in counts) await waitsForAccount(observer, laptop);
    else await other;
    await phone.run('commit;');
    await other;
    await matches(n);
  });
});

test('saves that reach a goal together', { timeout: 120_000 }, async t => {
  for (const order of orders) {
    const later = times => times[order.commit[1]], lastDevice = [phone, laptop][order.commit[1]], firstDevice = [phone, laptop][order.commit[0]];
    await scene(t, `the last two outcomes: ${words(['the phone', 'the laptop'], order)}`, { ...ten, green: range(1, 8) }, async n => {
      const times = await overlap(order, [phone, rate(n, 9)], [laptop, rate(n, 10)]);
      const list = await matches(n, { [outcomesOf(10)]: later(times), [theChapter(n, 1)]: later(times), [theSubject(n)]: later(times) });
      assert.deepEqual([own(list, lastDevice).length, own(list, firstDevice)], [3, []], 'the device whose save completed them shows the message');
    });
    await scene(t, `the fourth and fifth paper: ${words(['the phone', 'the laptop'], order)}`, {}, async n => {
      for (const item of range(1, 3)) await tablet.run(addPaper(n, item));
      await matches(n, { 'papers:5': later(await overlap(order, [phone, addPaper(n, 4)], [laptop, addPaper(n, 5)])) });
    });
    // Around midnight, and between time zones, two devices save on neighbouring dates. These zones are a day apart now.
    const [earlier, later_] = new Date().getUTCHours() >= 10 ? ['UTC', 'Pacific/Kiritimati'] : ['Etc/GMT+12', 'UTC'];
    await scene(t, `the last two days of a streak: ${words(['the earlier date', 'the later date'], order)}`, { outcomes: [1, 2], days: 5, zone: earlier }, async n => {
      await phone.signIn(n, earlier);
      await laptop.signIn(n, later_);
      await matches(n, { 'streak:7': later(await overlap(order, [phone, rate(n, 1, 'red')], [laptop, rate(n, 2, 'red')])) });
    });
  }
  await scene(t, 'the first one is undone at its last step', { ...ten, green: range(1, 8) }, async n => {
    await phone.run('begin;');
    await phone.run(rate(n, 9));
    await phone.run(lastStep);
    const second = laptop.study(rate(n, 10));
    await waits(observer, laptop);
    await phone.run('rollback;');
    await second;
    await matches(n, { [outcomesOf(10)]: undefined, [theChapter(n, 1)]: undefined });
    const time = await phone.study(rate(n, 9));
    await matches(n, { [outcomesOf(10)]: time, [theChapter(n, 1)]: time });
  });
});

test('open outcomes are deleted or moved away at the same moment', { timeout: 120_000 }, async t => {
  const remove = (n, item) => removeNode(n, outcome(n, item)), move = (n, item) => moveNode(n, outcome(n, item), null);
  for (const [name, first, second] of [['two deletions', remove, remove], ['a deletion and a move', remove, move], ['two moves', move, move]])
    for (const order of orders) await scene(t, `${name}: ${words(['the phone', 'the laptop'], order)}`, { outcomes: [1, 2, 3], chapters: { 1: [1, 2, 3] } }, async n => {
      const rated = await tablet.study(rate(n, 1));
      const times = await overlap(order, [phone, first(n, 2), change], [laptop, second(n, 3), change]);
      // Completed by the change that was saved last. A moved outcome is still open in its subject.
      const list = await matches(n, { [outcomesOf(1)]: rated, [theChapter(n, 1)]: times[order.commit[1]], [theSubject(n)]: name === 'two deletions' ? times[order.commit[1]] : undefined });
      assert.deepEqual(own(list, tablet), [outcomesOf(1)], 'the study save gets no credit for the rest');
    });
});

test('a study save and a change of the syllabus that has to wait half-way', { timeout: 120_000 }, async t => {
  const records = { outcomes: range(1, 12), chapters: { 1: [11, 12] } };
  await scene(t, 'the save is finished while the deletion of a chapter waits', { ...records, green: range(1, 9) }, async n => {
    await observer.run(`begin; select from public.custom_syllabus_nodes where id = '${outcome(n, 12)}' for update;`);
    const removal = laptop.run(removeNode(n, chapter(n, 1)));
    await tablet.maintain();
    await waits(tablet, laptop);
    const rated = await phone.study(rate(n, 10));
    await observer.run('commit;');
    const removed = await removal;
    const list = await matches(n, { [outcomesOf(10)]: rated, [theSubject(n)]: removed });
    assert.deepEqual(own(list, phone), [outcomesOf(10)]);
  });
  await scene(t, 'the deletion is finished while the save waits', { ...records, green: range(1, 9) }, async n => {
    await phone.run(rate(n, 10, 'red'));
    await observer.run(`begin; select from public.user_syllabus_progress where custom_syllabus_node_id = '${outcome(n, 10)}' for update;`);
    const save = phone.study(rate(n, 10));
    await tablet.maintain();
    await waits(tablet, phone);
    await laptop.run(removeNode(n, chapter(n, 1)));
    await observer.run('commit;');
    const rated = await save;
    await matches(n, { [outcomesOf(10)]: rated, [theSubject(n)]: rated });
  });
});

test('a goal that is reached again keeps its first time', { timeout: 120_000 }, async t => {
  for (const order of orders) await scene(t, words(['a new rating', 'the reversal'], order), { ...ten, outcomes: range(1, 11), green: range(1, 9) }, async n => {
    const first = await phone.study(rate(n, 10));
    await overlap(order, [phone, rate(n, 11)], [laptop, rate(n, 1, 'amber')]);
    await phone.run(rate(n, 1));
    await laptop.run(removeNode(n, outcome(n, 9)));
    await phone.run(rate(n, 10, 'red'));
    await phone.run(rate(n, 10));
    await matches(n, { [outcomesOf(10)]: first, [theChapter(n, 1)]: first });
  });
});

test('a subject is archived, restored or deleted while the student studies another one', { timeout: 120_000 }, async t => {
  // Five confident outcomes in the first subject, four of five in the second.
  const records = { outcomes: [...range(1, 5), ...range(101, 105)], green: [...range(1, 5), ...range(101, 104)] };
  for (const order of orders) {
    for (const [name, sql] of [['archived', n => archive(n, 1, true)], ['deleted', n => removeSubject(n, 1)]])
      await scene(t, `${name}: ${words(['the rating', 'the subject'], order)}`, records, async n => {
        const [rated] = await overlap(order, [phone, rate(n, 105)], [laptop, sql(n), change]);
        await matches(n, { [outcomesOf(10)]: order.commit[0] === 0 ? rated : undefined, [theSubject(n, 105)]: rated });
      });
    await scene(t, `restored: ${words(['the rating', 'the subject'], order)}`, records, async n => {
      await laptop.run(archive(n, 1, true));
      const times = await overlap(order, [phone, rate(n, 105)], [laptop, archive(n, 1, false), change]);
      await matches(n, { [outcomesOf(10)]: times[order.commit[1]], [theSubject(n, 105)]: times[0] });
    });
  }
});

test('changes with many rows', { timeout: 120_000 }, async t => {
  for (const order of orders) await scene(t, `new outcomes are imported: ${words(['the last rating', 'the import'], order)}`, { outcomes: [1, 2], green: [1] }, async n => {
    const [rated] = await overlap(order, [phone, rate(n, 2)], [laptop, addOutcomes(n, range(10, 69)), change]);
    await matches(n, { [theSubject(n)]: order.commit[0] === 0 ? rated : undefined });
  });
  await scene(t, 'ratings of an earlier backup are recorded, but make no study day', { outcomes: [1, 2] }, async n => {
    const imported = await laptop.run(rate(n, 1, 'green', '10000000-0000-8000-9000-000000000001'));
    await matches(n, { [outcomesOf(1)]: imported });
    assert.equal(await observer.run('select count(*) from public.activity_events;'), '0');
  });
  await scene(t, 'a chapter with its outcomes and ratings', { outcomes: range(1, 40), chapters: { 1: range(2, 40) }, green: range(1, 20) }, async n => {
    const removed = await laptop.run(removeNode(n, chapter(n, 1)));
    await matches(n, { [theSubject(n)]: removed, [outcomesOf(25)]: undefined });
  });
  await scene(t, 'a large import by a student whom PostgreSQL has not counted yet', { outcomes: [1] }, async other => {
    const n = ++last, many = (k, outcomes, ratings) => `insert into public.custom_syllabus_nodes(user_id,user_subject_id,node_type,title) select '${student(k)}','${subject(k)}','learning_outcome','Many' from generate_series(1,${outcomes});
      insert into public.user_syllabus_progress(user_id,user_subject_id,custom_syllabus_node_id,confidence_status,last_reviewed_at) select user_id,user_subject_id,id,'green',now()
      from public.custom_syllabus_nodes where user_id = '${student(k)}' and title = 'Many' limit ${ratings};`;
    // It counts only now and then. Until the next time it expects next to nothing from a student who wasn't there.
    await observer.run(many(other, 300, 200));
    await observer.run('analyze public.user_subjects, public.custom_syllabus_nodes, public.user_syllabus_progress, public.paper_attempts, public.activity_events;');
    await observer.run(account(n, { outcomes: range(1, 4) }));
    await phone.signIn(n);
    await laptop.signIn(n, 'UTC');
    // After a few calls it can keep a plan for good. This one is from before the import.
    for (let i = 0; i < 8; i++) await phone.run(summary);
    await observer.run(many(n, 5000, 4500));
    // Whatever join it chooses, a save has to be quick.
    for (const [device, item, plan, without] of [[phone, 1, 'the plan from before'], [laptop, 2, 'a new plan'], [laptop, 3, 'no hash join', 'enable_hashjoin'], [laptop, 4, 'no merge join', 'enable_mergejoin']]) {
      await laptop.run(`discard plans; ${without ? `set ${without} = off;` : ''}`);
      const { refused, warnings, ms } = await device.step(rate(n, item));
      if (without) await laptop.run(`reset ${without};`);
      t.diagnostic(`a rating among 5,000 outcomes, with ${plan}: ${ms} ms`);
      assert.deepEqual([refused, warnings], [undefined, 0]);
      assert.ok(ms < 500, ms + ' ms');
    }
    // Deleting so many outcomes takes seconds, as in v1.2.5: one of their foreign keys has no index. Only maintenance does it.
    await observer.run(`delete from auth.users where id = '${student(n)}';`, 60);
  });
  await scene(t, 'the whole account is deleted while a save is open', { outcomes: [1, 2], green: [1] }, async n => {
    await phone.run('begin;');
    await phone.run(rate(n, 1, 'red'));
    const removal = tablet.maintain().then(() => tablet.run(`delete from auth.users where id = '${student(n)}';`));
    await pause(50);
    await waits(observer, tablet);
    // Recording wants the row of the account, and the deletion wants the rating. Recording gives up, and both go through.
    assert.equal((await phone.step('commit;')).refused, undefined);
    await removal;
    assert.equal(await observer.run('select count(*) from public.user_milestones;'), '0');
  });
});

test('a change that does not go through leaves nothing behind', { timeout: 120_000 }, async t => {
  await scene(t, 'cancelled while it waits at its last step, then sent again', { ...ten, green: range(1, 8) }, async n => {
    await phone.run('begin;');
    await phone.run(rate(n, 9));
    await phone.run(lastStep);
    const save = laptop.step(rate(n, 10));
    await waits(observer, laptop);
    await observer.run(`select pg_cancel_backend(${laptop.id});`);
    assert.equal((await save).refused, '57014');
    await phone.run('commit;');
    assert.equal(await observer.run(`select count(*) from public.user_syllabus_progress where custom_syllabus_node_id = '${outcome(n, 10)}';`), '0');
    await matches(n, { [outcomesOf(10)]: undefined });
    const again = await laptop.study(rate(n, 10));
    await matches(n, { [outcomesOf(10)]: again, [theChapter(n, 1)]: again });
  });
  await scene(t, 'refused, because the record has changed on another device', { outcomes: [1, 2], green: [1] }, async n => {
    assert.equal((await laptop.step(`select from public.set_syllabus_progress('${subject(n)}',null,'${outcome(n, 1)}','red',99);`)).refused, '40001');
    await matches(n);
  });
});

test('trouble with recording never stops the work', { timeout: 120_000 }, async t => {
  const records = { outcomes: [1, 2, 3, 101], green: [1] };
  const lock = 'begin; lock table public.user_milestones in access exclusive mode;';
  const work = { 'a rating': n => rate(n, 2), 'a reversal': n => rate(n, 1, 'red'), 'a new paper': n => addPaper(n, 2), 'a deleted paper': n => removePaper(n, 1), 'a deleted outcome': n => removeNode(n, outcome(n, 3)),
    'new outcomes': n => addOutcomes(n, range(10, 69)), 'an archived subject': n => archive(n, 1, true), 'a deleted subject': n => removeSubject(n, 1) };
  for (const [name, sql] of Object.entries(work)) await scene(t, `${name}, while the achievements are locked as a whole`, records, async n => {
    await tablet.run(addPaper(n, 1));
    await observer.run(lock);
    const { refused, warnings, ms } = await laptop.step(sql(n));
    await observer.run('commit;');
    // One attempt for the whole change, however many rows and tables it has. Its limit is half a second.
    assert.deepEqual([refused, warnings], [undefined, 1]);
    assert.ok(ms < 3_000, ms + ' ms');
    t.diagnostic(`${name}: ${ms} ms`);
  });
  for (const [name, next, credited] of [
    ['a summary', n => summary, 'the save that earned it'], ['the next confident rating', n => rate(n, 2), 'the save that earned it'],
    // The one case in which the credit goes elsewhere. It takes a failure, and nobody may have asked or studied since.
    ['a change of the syllabus', n => removeNode(n, outcome(n, 3)), 'the change']]) await scene(t, `${name} makes up for it and credits ${credited}`, { outcomes: [1, 2, 3, 101] }, async n => {
    await observer.run(lock);
    const { rows: [rated] } = await phone.step(rate(n, 1));
    await observer.run('commit;');
    assert.deepEqual(await recorded(observer, n), {});
    const time = await laptop.run(next(n));
    assert.equal((await recorded(observer, n))[outcomesOf(1)], credited === 'the change' ? time : rated);
  });
  await scene(t, 'a summary that makes up for it is still open', { outcomes: [1, 2, 3] }, async n => {
    await observer.run(lock);
    const { rows: [rated] } = await phone.step(rate(n, 1));
    await observer.run('commit;');
    await tablet.run('begin;');
    await tablet.run(summary);
    const { refused, warnings, ms } = await laptop.step(rate(n, 2));
    await tablet.run('commit;');
    assert.deepEqual([refused, warnings], [undefined, 1]);
    assert.ok(ms < 3_000, ms + ' ms');
    assert.deepEqual(await recorded(observer, n), { [outcomesOf(1)]: rated });
  });
  await scene(t, 'a known limit: the evidence is gone before anything makes up for it', { outcomes: [1] }, async n => {
    await observer.run(lock);
    await phone.step(rate(n, 1));
    await observer.run('commit;');
    await phone.run(rate(n, 1, 'red'));
    assert.deepEqual(await recorded(observer, n), {});
  });
  // PostgreSQL gives back what a failed part of a function has locked. The lock of the account must not be among it.
  for (const [name, failing, next, goal] of [
    ['a reversal', n => rate(n, 1, 'red'), n => rate(n, 10), 'never reached'], ['the tenth rating', n => rate(n, 10), n => addPaper(n, 1), 'credited to it']])
    await scene(t, `${name} that can't be recorded still finishes before the next change (ten confident outcomes: ${goal})`, { ...ten, green: range(1, 9) }, async n => {
      await phone.run('begin;');
      const time = await phone.study(failing(n));
      await observer.run(lock);
      const { refused, warnings } = await phone.step(lastStep);
      await observer.run('commit;');
      assert.deepEqual([refused, warnings], [undefined, 1]);
      const saved = laptop.study(next(n));
      await waitsForAccount(observer, laptop);
      await phone.run('commit;');
      await saved;
      await matches(n);
      assert.equal((await recorded(observer, n))[outcomesOf(10)], goal === 'never reached' ? undefined : time);
    });
  await scene(t, 'another device hangs at its last step', { ...ten, green: range(1, 8) }, async n => {
    await phone.run('begin;');
    const first = await phone.study(rate(n, 9));
    await phone.run(lastStep);
    // PostgreSQL stops the clock of a request before it commits. So this limit can't end a save because of its recording.
    await laptop.run("set statement_timeout = '200ms';");
    // It waits longer for another save than for anything else, because no save of the app can really hang there.
    const { refused, warnings, ms, rows: [second] } = await laptop.step(rate(n, 10));
    assert.deepEqual([refused, warnings], [undefined, 1]);
    assert.ok(ms < 6_000, ms + ' ms');
    await phone.run('commit;');
    await phone.study(addPaper(n, 1));
    assert.equal((await recorded(observer, n))[outcomesOf(10)], [first, second].sort().at(-1));
  });
  await scene(t, 'a known limit: a reversal gives up waiting for such a device, which has counted the rating already', { ...ten, green: range(1, 9) }, async n => {
    await phone.run('begin;');
    const rated = await phone.study(rate(n, 10));
    await phone.run(lastStep);
    const { refused, warnings } = await laptop.step(rate(n, 1, 'red'));
    assert.deepEqual([refused, warnings], [undefined, 1]);
    // The saved records never held ten confident outcomes. The model can't tell, because its order is that of the lock.
    const confident = () => observer.run(`select count(*) from public.user_syllabus_progress where user_id = '${student(n)}' and confidence_status = 'green';`);
    const before = await confident();
    await phone.run('commit;');
    assert.deepEqual([before, await confident()], ['8', '9']);
    assert.equal((await recorded(observer, n))[outcomesOf(10)], rated);
  });
});

test('accounts have nothing to do with each other', { timeout: 120_000 }, async t => {
  await scene(t, 'two students with records, one of them at the last step', { ...ten, green: range(1, 9) }, async n => {
    const m = ++last;
    await observer.run(account(m, { ...ten, days: 6 }));
    await laptop.signIn(m, 'UTC');
    for (const item of range(1, 9)) await laptop.run(rate(m, item));
    const before = await recorded(observer, m);
    assert.deepEqual(Object.keys(before).sort(), ['outcomes:1', 'streak:7']);
    await phone.run('begin;');
    const mine = await phone.study(rate(n, 10));
    await phone.run(lastStep);
    // It would fail with a warning if it had to wait for the other account.
    const theirs = await laptop.study(rate(m, 10));
    assert.equal(await laptop.run(`select count(*) from public.user_milestones where user_id <> '${student(m)}';`), '0');
    assert.equal((await laptop.step(rate(n, 1, 'red').replace(/\(select version.*?null\)/s, '1'))).refused, '40001');
    await phone.run('commit;');
    await matches(n, { [outcomesOf(10)]: mine });
    const list = await matches(m, { [outcomesOf(10)]: theirs, 'streak:7': before['streak:7'] });
    assert.deepEqual([own(list, phone), Object.keys(list).filter(code => code.includes(':0') || code.includes(subject(n)))], [[], []]);
    await observer.run(`delete from auth.users where id = '${student(m)}';`);
  });
  await scene(t, 'restoring a subject does not hold up a rating before its last step', { outcomes: [1, 101] }, async n => {
    await laptop.run(archive(n, 101, true));
    await laptop.run('begin;');
    await laptop.run(archive(n, 101, false));
    await phone.study(rate(n, 1));
    await laptop.run('commit;');
    await matches(n);
  });
});

test('students from before the migration', { timeout: 120_000 }, async t => {
  const migration = readFileSync(new URL('../migrations/20261228131500_study_streaks.sql', import.meta.url), 'utf8');
  await t.test('the migration runs as a whole or not at all, so nobody saves anything between its steps', async () => {
    const beginning = migration.slice(0, migration.indexOf('alter table'));
    try {
      assert.match((await observer.step(beginning)).text, /Run the whole file as one transaction/);
      await observer.run('begin;');
      await observer.run(beginning);
    } finally { await observer.step('rollback;\nreset lock_timeout;'); }
  });
  const [start] = /insert into public\.user_milestones[^;]*cross join lateral[^;]*;/.exec(migration) ?? [];
  assert.ok(start, 'the migration records what existing students have reached');
  await scene(t, 'their list starts with the times of their own saves', { outcomes: range(1, 12), chapters: { 1: [1, 2], 2: [11, 12] } }, async n => {
    // As v1.2.5 left it: ten confident outcomes, one a day, and an open one in the second chapter.
    const day = item => `2026-11-${String(item).padStart(2, '0')}T08:00:00+00:00`;
    await observer.run(`insert into public.user_syllabus_progress(user_id,user_subject_id,custom_syllabus_node_id,confidence_status,last_reviewed_at) values ${range(1, 11).map(item => `('${student(n)}','${subject(n)}','${outcome(n, item)}','green','${day(item)}')`).join()};`);
    assert.deepEqual(await recorded(observer, n), {});
    await observer.run(start);
    const before = { [outcomesOf(1)]: day(1), [outcomesOf(10)]: day(10), [theChapter(n, 1)]: day(2) };
    assert.deepEqual(await recorded(observer, n), before);
    await observer.run(start);
    const removed = await phone.run(removeNode(n, outcome(n, 12)));
    assert.deepEqual(await recorded(observer, n), { ...before, [theChapter(n, 2)]: removed, [theSubject(n)]: removed });
  });
});

/** Any change the app can send, also one that no longer fits. */
function anyChange(n, random, count) {
  const pick = list => list[Math.floor(random() * list.length)], roll = random();
  const item = pick([...range(1, 12), ...range(101, 112)]), base = item > 100 ? 100 : 0, group = pick([1, 2, 3]) + base;
  if (roll < 0.52) return [rate(n, item), 'study'];
  if (roll < 0.65) return [rate(n, item, pick(['red', 'amber'])), 'study'];
  if (roll < 0.70) return [removeNode(n, outcome(n, item)), change];
  if (roll < 0.78) return [moveNode(n, outcome(n, item), pick([null, chapter(n, group)])), change];
  if (roll < 0.82) return [addOutcomes(n, [20 + base + count % 80], chapter(n, group)), change];
  if (roll < 0.86) return [archive(n, item, random() < 0.4), change];
  if (roll < 0.96) return [addPaper(n, count), 'study'];
  if (roll < 0.98) return [removePaper(n, 1 + Math.floor(random() * count)), change];
  return [removeNode(n, chapter(n, group)), change];
}
const many = { days: 6, outcomes: [...range(1, 12), ...range(101, 112)], chapters: { 1: [1, 2, 3], 2: [4, 5], 3: [6], 101: [101, 102, 103], 102: [104, 105], 103: [106] } };
const seeds = (process.env.SEEDS ?? '1,2,3,4').split(',').map(Number);
const dice = seed => () => (seed = seed * 48271 % 2147483647) / 2147483647;

test('changes in any order, compared with the model', { timeout: 120_000 }, async t => {
  await scene(t, 'one device, looked at after every change', many, async n => {
    const random = dice(20261228);
    let saved = 0;
    for (let count = 1; count <= 150; count++) {
      const answer = await phone.step(anyChange(n, random, count)[0]);
      assert.ok([undefined, '40001', '23505'].includes(answer.refused) && !answer.warnings, answer.text);
      if (answer.refused) continue;
      saved++;
      assert.deepEqual(await recorded(observer, n), await expected(observer, n), 'after change ' + count);
    }
    const list = await matches(n);
    t.diagnostic(`${saved} of 150 changes saved, ${Object.keys(list).length} achievements`);
    assert.ok(saved > 100 && Object.keys(list).length > 5);
  });
  const together = { runs: 0, saved: 0, reached: 0 };
  for (const seed of seeds) await scene(t, `five devices at once, seed ${seed}`, many, async n => {
    const working = all.slice(0, 5), slow = [], codes = {};
    for (const device of working) await device.signIn(n, device === phone ? undefined : 'UTC');
    let busy = true, looks = 0, count = 0;
    // At no moment may a goal be true in the saved records and missing in the list.
    const looking = (async () => {
      while (busy) {
        assert.equal(await observer.run(`select count(*) from private.reached_milestones('${student(n)}') r where not exists (select from public.user_milestones where user_id = '${student(n)}' and milestone_code = r.code);`), '0');
        looks++;
      }
    })();
    await Promise.all(working.map(async (device, i) => {
      const random = dice(seed * 1000 + i);
      for (let turn = 0; turn < 40; turn++) {
        const [sql, kind] = anyChange(n, random, ++count);
        await device.run('begin;');
        const answer = await device.step(sql);
        await pause(random() * 12);
        // Now and then a save is undone after it has recorded what it would have reached.
        const undone = !answer.refused && random() < 0.08;
        if (undone) await device.run(lastStep);
        const { refused, warnings, ms, text } = await device.step(answer.refused || undone ? 'rollback;' : 'commit;');
        assert.ok(!refused && !warnings, text);
        const result = answer.refused ?? (undone ? 'undone' : 'saved');
        codes[result] = (codes[result] ?? 0) + 1;
        if (result === 'saved') { slow.push(ms); if (kind === 'study') device.saves.push(answer.rows[0]); }
      }
    })).finally(() => { busy = false; });
    await looking;
    // Refused are only changes to a record that another device has changed or removed.
    assert.deepEqual(Object.keys(codes).filter(code => !['saved', 'undone', '40001', '23505'].includes(code)), [], JSON.stringify(codes));
    const list = await matches(n);
    // One device shows each message. The known exception is two saves that began in the same microsecond, and the database has to confirm it.
    const twins = JSON.parse(await observer.run("select coalesce(json_agg(at), '[]') from (select at from test_order.log group by at having count(distinct change) > 1) t;"));
    const twice = Object.keys(list).filter(code => working.filter(device => device.saves.includes(list[code])).length > 1);
    assert.deepEqual(twice.filter(code => !twins.includes(list[code])), []);
    t.diagnostic(`seed ${seed}: ${JSON.stringify(codes)}, ${Object.keys(list).length} achievements, ${looks} looks, slowest last step ${Math.max(...slow)} ms, ${twins.length} saves in the same microsecond`);
    together.runs++;
    together.saved += codes.saved;
    together.reached += Object.keys(list).length;
  });
  // Chance can keep one run from reaching many goals. All of them together must do enough for the comparisons to mean something.
  assert.ok(together.saved > 100 * together.runs && together.reached > 5 * together.runs, JSON.stringify(together));
});

test('the model itself', () => {
  // Small enough to check by hand. If the model were wrong in the same way as the database, the comparisons would prove nothing.
  const node = (key, parent, kind = 'learning_outcome', deleted) => [key, { id: key, parent_id: parent, node_type: kind, user_subject_id: 's', deleted_at: deleted }];
  const green = (key, deleted) => ['r' + key, { custom_syllabus_node_id: key, confidence_status: 'green', deleted_at: deleted }];
  const state = (nodes, ratings, archived = false) => ({ user_subjects: { s: { is_archived: archived } }, custom_syllabus_nodes: Object.fromEntries(nodes), user_syllabus_progress: Object.fromEntries(ratings) });
  const nodes = [node('c', null, 'topic'), node('p', 'c', 'subtopic'), node('a', 'c'), node('b', 'p'), node('d', null)];
  assert.deepEqual(reached(state(nodes, [green('a')])), ['outcomes:1']);
  assert.deepEqual(reached(state(nodes, [green('a'), green('b')])), ['outcomes:1', 'chapter:c']);
  assert.deepEqual(reached(state(nodes, [green('a'), green('b', 'now')])), ['outcomes:1']);
  assert.deepEqual(reached(state(nodes, [green('a'), green('b'), green('d')])), ['outcomes:1', 'chapter:c', 'subject:s']);
  assert.deepEqual(reached(state([...nodes.slice(0, 4), node('d', null, 'learning_outcome', 'now')], [green('a'), green('b')])), ['outcomes:1', 'chapter:c', 'subject:s']);
  assert.deepEqual(reached(state(nodes, [green('a'), green('b'), green('d')], true)), []);
  const days = dates => ({ activity_events: Object.fromEntries(dates.map((date, i) => [i, { event_type: 'study_day', study_date: date }])) });
  assert.deepEqual(reached(days(['2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02', '2026-03-03', '2026-03-03'])), []);
  assert.deepEqual(reached(days(['2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04'])), ['streak:7']);
});
