// Changes of one student that overlap on several devices. Whatever their order, the recorded study days and achievements have to be
// those of a reference model that replays the committed changes one after the other.
// Usage: node supabase/tests/achievement-order.mjs <local database container> [database]
// It needs a database without accounts, uses made-up ones and removes them at the end.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';
import { account, addOutcomes, addPaper, archive, changeNode, changePaper, chapter, dateIn, devices, emptyLog, expected, finishTask, interleave, isStudy, lastStep, moveNode, outcome, paper, pause, range,
  rate, reached, recorded, recordedDays, removeNode, removePaper, removeRating, removeSubject, renameNode, startLog, stopLog, streaks, student, subject, task, told, waits, waitsForAccount } from './devices.mjs';

const all = await devices('phone', 'laptop', 'tablet', 'watch', 'console', 'observer');
const [phone, laptop, tablet, , , observer] = all;
assert.equal(await observer.run('select count(*) from auth.users;'), '0', 'This database holds accounts, so nothing was changed.');
await observer.run(stopLog);
await observer.run(startLog);
after(async () => { try { await observer.run(stopLog); } finally { all.forEach(device => device.close()); } });

const summary = 'select public.study_summary();';
const outcomesOf = goal => `outcomes:${goal}`, theChapter = (n, item) => 'chapter:' + chapter(n, item), theSubject = (n, item) => 'subject:' + subject(n, item);
const own = (list, device) => Object.keys(list).filter(code => device.saves.includes(list[code])).sort();

/** Days and achievements equal the model before anybody asks for a summary, which would make up for missing achievements. The case
 *  shows what it is meant to show. The summary has nothing to add, and its numbers are those of the model. */
async function matches(n, wanted = {}) {
  const { days, achievements } = await expected(observer, n), list = await recorded(observer, n);
  assert.deepEqual(await recordedDays(observer, n), days, 'the study days are those of the model');
  assert.deepEqual(list, achievements, 'the achievements are those of the model');
  for (const [code, time] of Object.entries(wanted)) assert.equal(list[code], time, code);
  await tablet.signIn(n, 'UTC');
  const { at, answer } = JSON.parse(await tablet.run("select json_build_object('at', now(), 'answer', public.study_summary());"));
  assert.deepEqual(answer.milestones, list);
  assert.deepEqual(told(answer), streaks(Object.keys(days), dateIn('UTC', at)));
  return list;
}

let last = 0;
/** Works with a new student. The phone runs a version before v1.2.6, the laptop the present one. Nobody asks for a summary before the end. */
async function withStudent({ green = [], ...records }, body) {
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
    await observer.run(`delete from auth.users where id = '${student(n)}'; ${emptyLog}`);
  }
}
const scene = (t, name, records, body) => t.test(name, () => withStudent(records, body));
// Zones whose dates are a day apart now.
const [earlier, later] = new Date().getUTCHours() >= 10 ? ['UTC', 'Pacific/Kiritimati'] : ['Etc/GMT+12', 'UTC'];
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
    await waitsForAccount(observer, other[0]);
    await one[0].run('commit;');
    await second;
    await matches(n, { [outcomesOf(10)]: first === 'rating' ? time : undefined, [theSubject(n)]: first === 'rating' ? time : undefined });
  });
});

test('what waits for the last step of another change, and what does not', { timeout: 120_000 }, async t => {
  const records = { outcomes: [1, 2, 3, 101, 201], chapters: { 1: [1, 2] }, tasks: [1] }, today = { ...records, green: [1, 2] };
  const prepare = sql => n => tablet.run(sql(n));
  // Everything that can add to or take away from an achievement.
  const counts = {
    'a first confident rating': [today, n => rate(n, 3)],
    'a rating that becomes confident': [today, n => rate(n, 3), prepare(n => rate(n, 3, 'red'))],
    'a reversal': [today, n => rate(n, 1, 'red')],
    'a removed rating': [today, n => removeRating(n, 1)],
    'the first save on a date': [records, n => rate(n, 3, 'red')],
    'the first finished task on a date': [records, n => finishTask(n, 1)],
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
    'a finished task on a date that counts already': [today, n => finishTask(n, 1)],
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
    const second = times => times[order.commit[1]], lastDevice = [phone, laptop][order.commit[1]], firstDevice = [phone, laptop][order.commit[0]];
    await scene(t, `the last two outcomes: ${words(['the phone', 'the laptop'], order)}`, { ...ten, green: range(1, 8) }, async n => {
      const times = await overlap(order, [phone, rate(n, 9)], [laptop, rate(n, 10)]);
      const list = await matches(n, { [outcomesOf(10)]: second(times), [theChapter(n, 1)]: second(times), [theSubject(n)]: second(times) });
      assert.deepEqual([own(list, lastDevice).length, own(list, firstDevice)], [3, []], 'the device whose save completed them shows the message');
    });
    await scene(t, `the fourth and fifth paper: ${words(['the phone', 'the laptop'], order)}`, {}, async n => {
      for (const item of range(1, 3)) await tablet.run(addPaper(n, item));
      await matches(n, { 'papers:5': second(await overlap(order, [phone, addPaper(n, 4)], [laptop, addPaper(n, 5)])) });
    });
    // Around midnight, and between time zones, two devices save on neighbouring dates.
    await scene(t, `the last two days of a streak: ${words(['the earlier date', 'the later date'], order)}`, { outcomes: [1, 2], days: 5, zone: earlier }, async n => {
      await phone.signIn(n, earlier);
      await laptop.signIn(n, later);
      await matches(n, { 'streak:7': second(await overlap(order, [phone, rate(n, 1, 'red')], [laptop, rate(n, 2, 'red')])) });
    });
  }
  await scene(t, 'the first one is undone at its last step', { ...ten, green: range(1, 8) }, async n => {
    await phone.run('begin;');
    await phone.run(rate(n, 9));
    await phone.run(lastStep);
    const second = laptop.study(rate(n, 10));
    await waitsForAccount(observer, laptop);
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

// Six study days up to yesterday, and nine of ten outcomes are confident. A save that counts makes the seventh day.
const seventh = { outcomes: range(1, 10), chapters: { 1: [9, 10] }, days: 6, confident: range(1, 9), earned: [outcomesOf(1)], tasks: [101] };
const lastOnes = n => [outcomesOf(10), theChapter(n, 1), theSubject(n)];
const saves = {
  'a changed rating': { records: { ...seventh, unsure: [10] }, save: n => rate(n, 10), earns: lastOnes },
  'a first rating': { records: seventh, save: n => rate(n, 10), earns: lastOnes },
  'a paper': { records: seventh, save: n => addPaper(n, 1), earns: () => ['papers:1'] },
  'a finished task': { records: seventh, save: n => finishTask(n, 101), earns: () => [] },
};
/** Both have done their work before either is saved. Then they end in this order, and one of them may be undone. Returns their times. */
async function meet({ start, commit }, undone, ...changes) {
  const answers = await interleave(observer, [...start.map(i => [changes[i][0], 'begin;\n' + changes[i][1]]), ...commit.map(i => [changes[i][0], i === undone ? 'rollback;' : 'commit;'])]);
  // Two saves of the same record can't both go through. Nothing else may be refused, and everything has to be recorded.
  assert.deepEqual(answers.filter(({ refused, warnings }) => warnings || ![undefined, '40001'].includes(refused)).map(({ text }) => text), []);
  return start.map((_, i) => answers[start.indexOf(i)].rows[0]);
}
const endings = blocks => orders.flatMap(order => [undefined, 0, 1].map(undone => ({ order, undone })))
  // Who starts first makes no difference if both have finished their work. If they need the same record, it decides who is saved first.
  .filter(({ order: { start, commit }, undone }) => blocks ? start[0] === commit[0] && undone !== commit[1] : undone === undefined || start[0] === 0);
const ending = (names, { order, undone }) => words(names, order) + (undone === undefined ? '' : `, ${names[undone]} is undone`);

test('study in a subject that is archived, restored or deleted at the same moment', { timeout: 120_000 }, async t => {
  const changes = { archived: n => archive(n, 1, true), restored: n => archive(n, 1, false), deleted: n => removeSubject(n, 1) };
  for (const [kind, { records, save, earns }] of Object.entries(saves)) for (const [name, sql] of Object.entries(changes)) {
    const sameRecord = name === 'deleted' && ['a changed rating', 'a finished task'].includes(kind);
    for (const end of endings(sameRecord)) await scene(t, `${kind}, ${name}: ${ending(['the save', 'the subject'], end)}`, records, async n => {
      if (name === 'restored') await observer.run(`update public.user_subjects set is_archived = true where id = '${subject(n)}';`);
      const { order, undone } = end, [device, other] = order.start[0] ? [laptop, phone] : [phone, laptop];
      const [saved, changed] = await meet(order, undone, [device, save(n)], [other, sql(n)]);
      // Worked out by hand: a save counts if the subject was active when it was saved. Only what was saved before it matters.
      const changedBefore = undone !== 1 && order.commit[0] === 1, counts = undone !== 0 && changedBefore === (name === 'restored');
      // Restoring the subject afterwards brings the achievements, but no study day.
      const restoredLater = name === 'restored' && undone === undefined && !changedBefore;
      assert.equal(Object.keys(await recordedDays(observer, n)).length, counts ? 7 : 6, 'study days');
      const time = counts ? saved : restoredLater ? changed : undefined;
      await matches(n, { 'streak:7': counts ? saved : undefined, ...Object.fromEntries(earns(n).map(code => [code, time])) });
    });
    // The subject has its turn already. The save has done its work, waits for its own turn, and only then finds out whether it counts.
    if (name !== 'deleted') for (const end of ['commit', 'rollback']) await scene(t, `${kind} waits for its turn, ${name}: the subject ends with a ${end}`, records, async n => {
      if (name === 'restored') await observer.run(`update public.user_subjects set is_archived = true where id = '${subject(n)}';`);
      await laptop.run('begin;');
      await laptop.run(sql(n));
      await laptop.run(lastStep);
      const saving = phone.study(save(n));
      await waitsForAccount(observer, phone);
      await laptop.run(end + ';');
      const saved = await saving, counts = (name === 'restored') === (end === 'commit');
      assert.equal(Object.keys(await recordedDays(observer, n)).length, counts ? 7 : 6, 'study days');
      await matches(n, Object.fromEntries(['streak:7', ...earns(n)].map(code => [code, counts ? saved : undefined])));
    });
  }
});

test('an outcome is deleted, moved or made a chapter at the moment when it is rated', { timeout: 120_000 }, async t => {
  const changes = { deleted: n => removeNode(n, outcome(n, 10)), moved: n => moveNode(n, outcome(n, 10), null), 'made a chapter': n => changeNode(n, outcome(n, 10)) };
  for (const kind of ['a changed rating', 'a first rating']) for (const [name, sql] of Object.entries(changes))
    for (const end of endings(name === 'deleted')) await scene(t, `${kind}, ${name}: ${ending(['the save', 'the outcome'], end)}`, saves[kind].records, async n => {
      const { order, undone } = end, [device, other] = order.start[0] ? [laptop, phone] : [phone, laptop];
      const [saved] = await meet(order, undone, [device, saves[kind].save(n)], [other, sql(n)]);
      const changedBefore = undone !== 1 && order.commit[0] === 1, counts = undone !== 0 && (name === 'moved' || !changedBefore);
      assert.equal(Object.keys(await recordedDays(observer, n)).length, counts ? 7 : 6, 'study days');
      await matches(n, { 'streak:7': counts ? saved : undefined, [outcomesOf(10)]: counts ? saved : undefined });
    });
});

test('a task without a subject, and other work on the same date', { timeout: 120_000 }, async t => {
  await scene(t, 'a finished task without a subject counts, whatever happens to the subjects', { ...seventh, tasks: [1] }, async n => {
    const [saved] = await meet(orders[1], undefined, [phone, finishTask(n, 1)], [laptop, archive(n, 1, true)]);
    await matches(n, { 'streak:7': saved });
  });
  await scene(t, 'the first save does not count, the second one makes the day', { ...seventh, outcomes: [...range(1, 10), 101] }, async n => {
    await meet(orders[1], undefined, [phone, rate(n, 10)], [laptop, archive(n, 1, true)]);
    assert.equal((await recorded(observer, n))['streak:7'], undefined);
    await matches(n, { 'streak:7': await phone.study(rate(n, 101, 'red')) });
  });
  const stored = n => observer.run(`select count(*) from public.activity_events where user_id = '${student(n)}' and event_type = 'study_day';`);
  await scene(t, 'two saves in the same moment make one day, stored once', seventh, async n => {
    const [, second] = await meet(orders[1], undefined, [phone, rate(n, 10)], [laptop, addPaper(n, 1)]);
    assert.equal(await stored(n), '7');
    await matches(n, { 'streak:7': second });
  });
  await scene(t, 'a save that waits for its turn, while another one stores the same date, does not store it again', seventh, async n => {
    await phone.run('begin;');
    const first = await phone.study(rate(n, 10));
    await phone.run(lastStep);
    const second = laptop.study(addPaper(n, 1));
    await waitsForAccount(observer, laptop);
    await phone.run('commit;');
    await second;
    assert.equal(await stored(n), '7');
    await matches(n, { 'streak:7': first });
  });
  await scene(t, 'several papers in one save: the day needs only one of them in an active subject', seventh, async n => {
    await laptop.run(archive(n, 1, true));
    const papers = items => addPaper(n, 1).replace(/values \(.*?\) returning/, `values ${items.map(([item, about]) => /\(.*\)/.exec(addPaper(n, item, undefined, about).split(' returning')[0].split('values ')[1])[0]).join()} returning`);
    await phone.study(papers([[1, 1], [2, 1]]));
    assert.equal(await stored(n), '6');
    await matches(n, { 'streak:7': await phone.study(papers([[3, 1], [4, 101], [5, 1]])) });
    assert.equal(await stored(n), '7');
  });
  await scene(t, 'a save that changes nothing, and a task that is reopened', { ...seventh, unsure: [10] }, async n => {
    await phone.run(rate(n, 10, 'amber'));
    await laptop.run('begin;');
    await laptop.run(finishTask(n, 101));
    await laptop.run(finishTask(n, 101, false));
    await laptop.run('commit;');
    assert.equal(Object.keys(await recordedDays(observer, n)).length, 6);
    await matches(n, { 'streak:7': undefined });
  });
});

test('a save that begins before midnight and is finished after it', { timeout: 120_000 }, async t => {
  // A made-up zone in which midnight comes in four to five seconds.
  const midnight = Math.ceil(Date.parse(await observer.run("select to_json(clock_timestamp())#>>'{}';")) / 1_000) + 4, day = 86_400;
  const ahead = (day - midnight % day) % day, distance = ahead > 14 * 3_600 ? ahead - day : ahead, size = Math.abs(distance);
  const zone = `XXX${distance < 0 ? '+' : '-'}${[size / 3_600, size / 60 % 60, size % 60].map(part => String(Math.floor(part)).padStart(2, '0')).join(':')}`;
  await scene(t, 'counts for the date on which it began', { outcomes: [1, 2], days: 5, zone }, async n => {
    await laptop.signIn(n, zone);
    await laptop.run('begin;');
    const before = await laptop.study(rate(n, 1, 'red'));
    assert.ok(Date.parse(before) < midnight * 1_000, 'the save began too late for this test');
    await pause(midnight * 1_000 + 200 - Date.now());
    while (Number(await observer.run('select extract(epoch from clock_timestamp());')) <= midnight) await pause(50);
    await laptop.run('commit;');
    const after = await laptop.study(rate(n, 2, 'red'));
    const [first, second] = [before, after].map(time => dateIn(zone, time));
    assert.equal(Date.parse(second) - Date.parse(first), day * 1_000, 'the dates are neighbours');
    const days = await recordedDays(observer, n);
    assert.deepEqual([days[first], days[second]], [before, after]);
    await matches(n, { 'streak:7': after });
  });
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
});

test('the whole account is deleted while a save is open', { timeout: 120_000 }, async t => {
  // The rating is there already. So the save itself needs nothing from the account, and the deletion waits for it. A new study day and
  // a new achievement refer to the account. Recording them wants what the deletion holds, and gives up after half a second.
  const locked = '55P03 canceling statement due to lock timeout', noDay = `Study day not recorded: ${locked}`, noGoal = `Achievements not recorded: ${locked}`;
  const work = {
    'a new study day and a new achievement': { records: { days: 6 }, expect: [noDay, 'Achievements not recorded, the account is locked'] },
    'a new achievement on a date that counts already': { records: { days: 0 }, before: n => rate(n, 2, 'red'), expect: [noGoal] },
    'a reversal, which has nothing to record': { records: { days: 0, confident: [3] }, before: n => rate(n, 2, 'red'), save: n => rate(n, 3, 'red'), expect: [] },
  };
  for (const [name, { records, before, save = n => rate(n, 1), expect }] of Object.entries(work)) for (const end of ['commit', 'rollback'])
    await scene(t, `${name}: the deletion ends with a ${end}`, { outcomes: [1, 2, 3], unsure: [1], ...records }, async n => {
      if (before) await tablet.signIn(n, 'UTC').then(() => tablet.run(before(n)));
      const known = await recorded(observer, n), days = await recordedDays(observer, n);
      await phone.run('begin;');
      const time = await phone.study(save(n));
      await tablet.maintain();
      await tablet.run('begin;');
      const removal = tablet.step(`delete from auth.users where id = '${student(n)}';`);
      await waits(observer, tablet);
      const saved = phone.step('commit;');
      // It really tries: while it records, it waits for the row of the account that the deletion holds.
      if (expect.length) {
        await waits(observer, phone);
        assert.equal(await observer.run(`select pg_blocking_pids(${phone.id}) = array[${tablet.id}] and exists (select from pg_locks where pid = ${phone.id} and relation = 'auth.users'::regclass);`), 't');
      }
      const { refused, text, ms } = await saved;
      assert.deepEqual([refused, [...text.matchAll(/WARNING: +(.*?)(?= WARNING:|$)/g)].map(([, note]) => note)], [undefined, expect]);
      t.diagnostic(`${name}: the last step took ${ms} ms`);
      assert.equal((await removal).refused, undefined, 'the deletion goes through');
      await tablet.run(end + ';');
      const rows = table => observer.run(`select count(*) from public.${table} where user_id = '${student(n)}';`);
      if (end === 'commit') return assert.deepEqual([await rows('user_syllabus_progress'), await rows('activity_events'), await rows('user_milestones')], ['0', '0', '0'], 'nothing is left of the account');
      // The account stays, with the work and with what it had before. The next save adds the day, and the achievement gets its own time.
      assert.deepEqual([await recorded(observer, n), await recordedDays(observer, n)], [known, days]);
      const next = await laptop.study(rate(n, 2, 'amber')), list = await laptop.run(summary);
      if (expect.length) assert.equal(JSON.parse(list).milestones[outcomesOf(1)], time);
      assert.equal(Object.values(await recordedDays(observer, n)).includes(next), Boolean(records.days));
    });
  // PostgreSQL looks for a deadlock once, a second after the deletion began to wait. If the save is waiting for the account just then, it refuses the deletion.
  await scene(t, 'a known limit: the deletion has waited for most of a second when the save is finished, and has to be repeated', { outcomes: [1], unsure: [1], days: 6 }, async n => {
    await phone.run('begin;');
    const time = await phone.study(rate(n, 1));
    await tablet.maintain();
    const removal = tablet.step(`delete from auth.users where id = '${student(n)}';`);
    await waits(observer, tablet);
    await pause(700);
    await phone.run('commit;');
    assert.equal((await removal).refused, '40P01');
    await matches(n, { [outcomesOf(1)]: time, 'streak:7': time });
    await tablet.maintain();
    await tablet.run(`delete from auth.users where id = '${student(n)}';`);
    assert.equal(await observer.run(`select count(*) from public.user_syllabus_progress where user_id = '${student(n)}';`), '0');
  });
});

test('a change that does not go through leaves nothing behind', { timeout: 120_000 }, async t => {
  await scene(t, 'cancelled while it waits at its last step, then sent again', { ...ten, green: range(1, 8) }, async n => {
    await phone.run('begin;');
    await phone.run(rate(n, 9));
    await phone.run(lastStep);
    const save = laptop.step(rate(n, 10));
    await waitsForAccount(observer, laptop);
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
  await scene(t, 'the study days are locked as a whole: the achievements are recorded, and the next save on that date adds the day', { outcomes: [1, 2], days: 6 }, async n => {
    await observer.run('begin; lock table public.activity_events in access exclusive mode;');
    const { refused, text, ms, rows: [rated] } = await laptop.step(rate(n, 1));
    await observer.run('commit;');
    assert.match(text, /^(?!.*Achievements).*Study day not recorded: 55P03/);
    assert.deepEqual([refused, await recorded(observer, n), Object.keys(await recordedDays(observer, n)).length], [undefined, { [outcomesOf(1)]: rated }, 6]);
    assert.ok(ms < 3_000, ms + ' ms');
    t.diagnostic(`the study days are locked as a whole: ${ms} ms`);
    const next = await laptop.study(rate(n, 2, 'red'));
    assert.deepEqual(await recorded(observer, n), { [outcomesOf(1)]: rated, 'streak:7': next });
  });
  // Each save needs its own tables for its day and nothing else. Something that has locked another one can't cost it the day.
  const elsewhere = {
    'a rating': [n => rate(n, 1), ['paper_attempts', 'calendar_events']],
    'a paper': [n => addPaper(n, 1), ['custom_syllabus_nodes', 'syllabus_nodes', 'user_syllabus_progress', 'calendar_events']],
    'a finished task': [n => finishTask(n, 101), ['custom_syllabus_nodes', 'syllabus_nodes', 'user_syllabus_progress', 'paper_attempts']],
    'a finished task without a subject': [n => finishTask(n, 1), ['user_subjects']],
  };
  for (const [name, [save, tables]] of Object.entries(elsewhere)) for (const table of tables)
    await scene(t, `${name}, while ${table} is locked as a whole: the study day and its streak are recorded`, { outcomes: [1, 2], days: 6, tasks: [1, 101] }, async n => {
      await observer.run(`begin; lock table public.${table} in access exclusive mode;`);
      const { refused, ms, rows: [time] } = await laptop.step(save(n));
      await observer.run('commit;');
      assert.deepEqual([refused, Object.keys(await recordedDays(observer, n)).length, (await recorded(observer, n))['streak:7']], [undefined, 7, time]);
      assert.ok(ms < 3_000, ms + ' ms');
      // Only the other achievements are worked out from ratings, outcomes and papers together. They follow with a summary.
      if (!name.includes('task') && /progress|attempts|custom/.test(table)) await laptop.run(summary);
      await matches(n);
    });
  await scene(t, 'a finished task in a subject, while the subjects are locked as a whole: the next save on that date adds the day', { outcomes: [1, 2], days: 6, tasks: [101] }, async n => {
    await observer.run('begin; lock table public.user_subjects in access exclusive mode;');
    const { refused, text, ms } = await laptop.step(finishTask(n, 101));
    await observer.run('commit;');
    assert.match(text, /^(?!.*Achievements).*Study day not recorded: 55P03/);
    assert.deepEqual([refused, await recorded(observer, n), Object.keys(await recordedDays(observer, n)).length], [undefined, {}, 6]);
    assert.ok(ms < 3_000, ms + ' ms');
    const next = await laptop.study(rate(n, 2, 'red'));
    assert.deepEqual(await recorded(observer, n), { 'streak:7': next });
  });
  await scene(t, 'the achievements are locked as a whole: the day is recorded, and a summary adds the rest', { outcomes: [1, 2], days: 6 }, async n => {
    await observer.run(lock);
    const { refused, warnings, ms, rows: [rated] } = await laptop.step(rate(n, 1));
    await observer.run('commit;');
    assert.deepEqual([refused, warnings, await recorded(observer, n), Object.keys(await recordedDays(observer, n)).length], [undefined, 1, {}, 7]);
    assert.ok(ms < 3_000, ms + ' ms');
    t.diagnostic(`the achievements are locked as a whole: ${ms} ms`);
    await laptop.run(summary);
    await matches(n, { [outcomesOf(1)]: rated, 'streak:7': rated });
  });
  await scene(t, 'many papers at once, while the study days are locked as a whole: one attempt for all of them', { days: 6 }, async n => {
    await observer.run('begin; lock table public.activity_events in access exclusive mode;');
    const { refused, warnings, ms } = await laptop.step(addPaper(n, 1).replace(/values (\(.*?\)) returning/, (_, row) => `values ${range(1, 20).map(item => row.replace(paper(n, 1), paper(n, item))).join()} returning`));
    await observer.run('commit;');
    assert.deepEqual([refused, warnings, Object.keys(await recorded(observer, n)).sort()], [undefined, 1, ['papers:1', 'papers:10', 'papers:5']]);
    assert.ok(ms < 3_000, ms + ' ms');
  });
  await scene(t, 'the turn does not come: the day is judged by what can be seen, and nothing else is recorded', { ...seventh, outcomes: [...range(1, 10), 101] }, async n => {
    await phone.run('begin;');
    await phone.run(rate(n, 101));
    await phone.run(lastStep);
    const { refused, warnings, ms } = await laptop.step(addPaper(n, 1));
    assert.deepEqual([refused, warnings], [undefined, 1]);
    assert.ok(ms < 6_000, ms + ' ms');
    assert.deepEqual([Object.keys(await recordedDays(observer, n)).length, Object.keys(await recorded(observer, n))], [7, [outcomesOf(1)]]);
    await phone.run('rollback;');
    await laptop.run(summary);
    assert.deepEqual(Object.keys(await recorded(observer, n)).sort(), [outcomesOf(1), 'papers:1', 'streak:7']);
  });
  await scene(t, 'another device hangs at its last step', { ...ten, green: range(1, 8) }, async n => {
    await phone.run('begin;');
    const first = await phone.study(rate(n, 9));
    await phone.run(lastStep);
    // PostgreSQL stops the clock of a request before it commits. So this limit can't end a save because of its recording.
    await laptop.run("set statement_timeout = '200ms';");
    // It waits longer for its turn than for anything else, because without it an achievement can get lost.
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
    // The saved records never held ten confident outcomes, and the model knows that.
    const confident = () => observer.run(`select count(*) from public.user_syllabus_progress where user_id = '${student(n)}' and confidence_status = 'green';`);
    const before = await confident();
    await phone.run('commit;');
    assert.deepEqual([before, await confident()], ['8', '9']);
    assert.deepEqual([(await expected(observer, n)).achievements[outcomesOf(10)], (await recorded(observer, n))[outcomesOf(10)]], [undefined, rated]);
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
  if (roll < 0.48) return [rate(n, item), 'study'];
  if (roll < 0.52) return [finishTask(n, pick([1, 2, 3, 101, 102, 201, 202])), 'study'];
  if (roll < 0.65) return [rate(n, item, pick(['red', 'amber'])), 'study'];
  if (roll < 0.70) return [removeNode(n, outcome(n, item)), change];
  if (roll < 0.78) return [moveNode(n, outcome(n, item), pick([null, chapter(n, group)])), change];
  if (roll < 0.82) return [addOutcomes(n, [20 + base + count % 80], chapter(n, group)), change];
  if (roll < 0.86) return [archive(n, item, random() < 0.4), change];
  if (roll < 0.96) return [addPaper(n, count), 'study'];
  if (roll < 0.98) return [removePaper(n, 1 + Math.floor(random() * count)), change];
  return [removeNode(n, chapter(n, group)), change];
}
const many = { days: 6, tasks: [1, 2, 3, 101, 102, 201, 202], outcomes: [...range(1, 12), ...range(101, 112)], chapters: { 1: [1, 2, 3], 2: [4, 5], 3: [6], 101: [101, 102, 103], 102: [104, 105], 103: [106] } };
const seeds = (process.env.SEEDS ?? '1,2,3,4').split(',').map(Number);
const dice = seed => () => (seed = seed * 48271 % 2147483647) / 2147483647;

/** One change around a small subject, most of all what decides whether other work in it counts. */
function smallChange(n, random, count) {
  const pick = list => list[Math.floor(random() * list.length)], roll = random(), item = pick([1, 2, 2, 101]);
  if (roll < 0.34) return rate(n, item, pick(['green', 'green', 'amber', 'red']));
  if (roll < 0.44) return addPaper(n, count, undefined, pick([1, 1, 101]));
  if (roll < 0.56) return finishTask(n, pick([1, 101, 101, 201]), random() < 0.9);
  if (roll < 0.84) return archive(n, pick([1, 1, 1, 101]), random() < 0.5);
  if (roll < 0.88) return removeSubject(n, pick([1, 101]));
  if (roll < 0.91) return removeNode(n, outcome(n, item));
  if (roll < 0.95) return changeNode(n, outcome(n, item));
  if (roll < 0.97) return removeRating(n, item);
  // An earlier backup, imported again.
  return random() < 0.5 ? rate(n, 3, 'green', `10000000-0000-8000-9000-${String(count).padStart(12, '0')}`) : addPaper(n, count, `10000000-0000-8000-9000-${String(count).padStart(12, '0')}`);
}
/** The steps of three devices in a random order. One of them studies, another one changes whether that subject counts, the third does anything. */
function smallRound(n, random, archived, devices) {
  const pick = list => list[Math.floor(random() * list.length)], left = [...devices];
  const first = [pick([rate(n, 1), rate(n, 2, pick(['green', 'red'])), addPaper(n, 90), finishTask(n, 101)]), pick([archive(n, 1, !archived), archive(n, 1, !archived), archive(n, 1, !archived), removeSubject(n, 1)])];
  let count = 0;
  const plans = devices.map((_, i) => {
    const [device] = left.splice(Math.floor(random() * left.length), 1);
    return [first[i] ?? smallChange(n, random, ++count), ...random() < 0.3 ? [smallChange(n, random, ++count)] : []].flatMap(sql => [[device, 'begin;\n' + sql], [device, random() < 0.12 ? 'rollback;' : 'commit;']]);
  });
  const steps = [];
  while (plans.some(plan => plan.length)) steps.push(pick(plans.filter(plan => plan.length)).shift());
  return steps;
}

test('the first saves of a date in any order of steps, compared with the model', { timeout: 120_000 }, async t => {
  const together = { rounds: 0, made: 0, idle: 0, streaks: 0 };
  for (const seed of seeds) await t.test('seed ' + seed, async () => {
    const random = dice(seed * 7919), pick = list => list[Math.floor(random() * list.length)];
    for (let round = 1; round <= 20; round++) {
      const goal = pick([7, 7, 14]), confident = pick([[], [1]]), earned = [...confident.map(() => outcomesOf(1)), ...goal > 7 ? ['streak:7'] : []];
      await withStudent({ outcomes: [1, 2, 3, 101], chapters: { 1: [1, 2] }, days: goal - 1 - pick([0, 0, 1]), zone: earlier, tasks: [1, 101, 201], confident, unsure: pick([[], [2]]), earned }, async n => {
        const archived = random() < 0.5;
        if (archived) await observer.run(`update public.user_subjects set is_archived = true where id = '${subject(n)}';`);
        await laptop.signIn(n, pick(['UTC', earlier, later]));
        await tablet.signIn(n, pick(['UTC', earlier, later]));
        const steps = smallRound(n, random, archived, [phone, laptop, tablet]);
        const answers = await interleave(observer, steps);
        assert.deepEqual(answers.filter(({ refused, warnings }) => warnings || ![undefined, '40001', '23505', 'P0002'].includes(refused)).map(({ text }) => text), [], `round ${round}`);
        const { days, idle } = await expected(observer, n), before = goal - 1;
        try { await matches(n); } catch (error) { error.message = `round ${round}: ${error.message}\n${steps.map(([device, sql]) => device.name + ': ' + sql.replace(/\s+/g, ' ')).join('\n')}`; throw error; }
        together.rounds++;
        together.made += Object.values(days).filter(at => Date.parse(at) > Date.now() - 60_000).length;
        together.idle += idle;
        together.streaks += Object.keys(days).length > before ? 1 : 0;
      });
    }
  });
  t.diagnostic(JSON.stringify(together));
  // Both answers have to come up often, or the comparisons would mean little.
  assert.ok(together.made > together.rounds * 0.5 && together.idle > together.rounds * 0.3, JSON.stringify(together));
});

test('changes in any order, compared with the model', { timeout: 120_000 }, async t => {
  await scene(t, 'one device, looked at after every change', many, async n => {
    const random = dice(20261228);
    let saved = 0;
    for (let count = 1; count <= 150; count++) {
      const answer = await phone.step(anyChange(n, random, count)[0]);
      assert.ok([undefined, '40001', '23505'].includes(answer.refused) && !answer.warnings, answer.text);
      if (answer.refused) continue;
      saved++;
      const { days, achievements } = await expected(observer, n);
      assert.deepEqual([await recordedDays(observer, n), await recorded(observer, n)], [days, achievements], 'after change ' + count);
    }
    const list = await matches(n);
    t.diagnostic(`${saved} of 150 changes saved, ${Object.keys(list).length} achievements`);
    assert.ok(saved > 100 && Object.keys(list).length > 5);
  });
  const together = { runs: 0, saved: 0, reached: 0 };
  for (const seed of seeds) await scene(t, `five devices at once, seed ${seed}`, many, async n => {
    const working = all.slice(0, 5), slow = [], codes = {};
    // Together they save on two dates.
    for (const device of working) await device.signIn(n, { phone: undefined, tablet: earlier, watch: later }[device.name] ?? (device === phone ? undefined : 'UTC'));
    let busy = true, looks = 0, count = 0;
    // At no moment may a goal be true in the saved records and missing in the list.
    const looking = (async () => {
      while (busy) {
        assert.equal(await observer.run(`select count(*) from (select * from private.reached_milestones('${student(n)}') union all select * from private.reached_streaks('${student(n)}')) r where not exists (select from public.user_milestones where user_id = '${student(n)}' and milestone_code = r.code);`), '0');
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
  const reachedIn = (nodes, ratings, archived) => reached(state(nodes, ratings, archived)), state = (nodes, ratings, archived = false) => ({ user_subjects: { s: { is_archived: archived } }, custom_syllabus_nodes: Object.fromEntries(nodes), user_syllabus_progress: Object.fromEntries(ratings) });
  const nodes = [node('c', null, 'topic'), node('p', 'c', 'subtopic'), node('a', 'c'), node('b', 'p'), node('d', null)];
  assert.deepEqual(reachedIn(nodes, [green('a')]), ['outcomes:1']);
  assert.deepEqual(reachedIn(nodes, [green('a'), green('b')]), ['outcomes:1', 'chapter:c']);
  assert.deepEqual(reachedIn(nodes, [green('a'), green('b', 'now')]), ['outcomes:1']);
  assert.deepEqual(reachedIn(nodes, [green('a'), green('b'), green('d')]), ['outcomes:1', 'chapter:c', 'subject:s']);
  assert.deepEqual(reachedIn([...nodes.slice(0, 4), node('d', null, 'learning_outcome', 'now')], [green('a'), green('b')]), ['outcomes:1', 'chapter:c', 'subject:s']);
  assert.deepEqual(reachedIn(nodes, [green('a'), green('b'), green('d')], true), []);
  const week = ['2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02', '2026-03-03'];
  assert.deepEqual(reached({}, [...week, '2026-03-03']), []);
  assert.deepEqual(reached({}, [...week, '2026-03-04']), ['streak:7']);
  // Alive on the day after, then over. A day that is later than today belongs to the streak it touches.
  const numbers = (dates, today) => { const { current, best, total, last7, last30 } = streaks(dates, today); return [current, best, total, last7, last30]; };
  assert.deepEqual([numbers(week, '2026-03-03'), numbers(week, '2026-03-04'), numbers(week, '2026-03-05'), numbers([], '2026-03-05')], [[6, 6, 6, 6, 6], [6, 6, 6, 6, 6], [0, 6, 6, 5, 6], [0, 0, 0, 0, 0]]);
  assert.deepEqual([numbers([...week, '2026-03-05'], '2026-03-05'), numbers(week, '2026-03-02'), numbers([...week, '2026-03-05'], '2026-04-01')], [[1, 6, 7, 6, 7], [6, 6, 6, 5, 5], [0, 6, 7, 0, 2]]);
  // The same dates as in the database rules.
  assert.deepEqual([['America/New_York', '2027-01-01T04:59:59Z'], ['America/New_York', '2027-01-01T05:00:00Z'], ['Europe/London', '2027-03-28T23:30:00Z'], ['Europe/London', '2027-10-31T23:30:00Z'], ['Pacific/Kiritimati', '2026-12-28T10:00:00Z'],
    ['Etc/GMT+12', '2026-12-28T11:59:00Z'], ['Nowhere/Land', '2026-12-28T23:59:00Z'], [null, '2026-12-28T12:00:00Z'], ['XXX-14:00:00', '2026-12-28T10:00:00Z'], ['XXX+00:00:01', '2026-12-28T00:00:00Z']].map(([zone, at]) => dateIn(zone, at)),
  ['2026-12-31', '2027-01-01', '2027-03-29', '2027-10-31', '2026-12-29', '2026-12-27', '2026-12-28', '2026-12-28', '2026-12-29', '2026-12-27']);
  // What makes a study day: the change itself, and the records after it.
  const now = { deleted_at: 'now' }, records = { user_subjects: { s: {}, archived: { is_archived: true }, deleted: now },
    custom_syllabus_nodes: { outcome: { node_type: 'learning_outcome' }, chapter: { node_type: 'topic' }, gone: { node_type: 'learning_outcome', ...now } } };
  const counts = (kind, before, record, more = {}) => { const row = { id: 'r', user_subject_id: 's', custom_syllabus_node_id: 'outcome', ...record, ...more }; return isStudy({ kind, before, record: row }, { ...records, [kind]: { r: row } }); };
  const rating = (before, after, more) => counts('user_syllabus_progress', before && { confidence_status: before }, { confidence_status: after }, more);
  assert.deepEqual([rating(null, 'red'), rating('red', 'amber'), rating('green', 'red'), rating('red', 'red'), rating('red', null), rating(null, null)], [true, true, true, false, false, false]);
  assert.deepEqual(['archived', 'deleted', 'unknown'].map(user_subject_id => rating(null, 'green', { user_subject_id })), [false, false, false]);
  assert.deepEqual(['chapter', 'gone', 'unknown'].map(custom_syllabus_node_id => rating(null, 'green', { custom_syllabus_node_id })), [false, false, false]);
  const imported = { client_operation_id: '10000000-0000-8000-9000-000000000001' }, own = { client_operation_id: '10000000-0000-4000-8000-000000000001' };
  assert.deepEqual([rating(null, 'green', imported), rating(null, 'green', own), rating('red', 'green', now)], [false, true, false]);
  const paperOf = (before, more) => counts('paper_attempts', before, {}, more), taskOf = (before, after, more) => counts('calendar_events', before, { completed_at: after }, more);
  assert.deepEqual([paperOf(null), paperOf(null, imported), paperOf({}), paperOf(null, now), paperOf(null, { user_subject_id: 'archived' })], [true, false, false, false, false]);
  const open = { completed_at: null }, done = { completed_at: 'before' };
  assert.deepEqual([taskOf(open, 'now'), taskOf(done, 'now'), taskOf(done, null), taskOf(null, 'now'), taskOf(open, 'now', now)], [true, false, false, false, false]);
  assert.deepEqual([null, 'archived', 'deleted'].map(user_subject_id => taskOf(open, 'now', { user_subject_id })), [true, false, false]);
});
