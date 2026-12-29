// Devices of made-up students as database sessions that stay open, so a test can place every step of every transaction.
// A reference model works out what has to be recorded, one committed change after the other, without any concurrency. It never sees
// what the database has recorded: neither study days nor achievements.
import { spawn } from 'node:child_process';

const [container, database = 'postgres'] = process.argv.slice(2);
if (!/^supabase_db_[a-z0-9-]+$/.test(container ?? '')) throw Error('Name the local database container, for example supabase_db_study-buddy-hub');

export const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export class Device {
  #output = ''; #steps = 0; #open; #last;
  constructor(name) {
    this.name = name;
    this.saves = [];
    this.psql = spawn('docker', ['exec', '-i', container, 'sh', '-c', `exec psql -U postgres -d ${database} -qAtX 2>&1`], { stdio: 'pipe' });
    this.psql.stdout.setEncoding('utf8').on('data', text => { this.#output += text; this.#look(); });
    this.psql.on('close', () => this.#open?.reject(Error(`${name} lost its connection. ${this.#output}`)));
  }

  /** The answer to a step is complete when psql has printed its mark. */
  #look() {
    const start = this.#open ? this.#output.indexOf(this.#open.mark) : -1, end = this.#output.indexOf('\n', start);
    if (start < 0 || end < 0) return;
    const [, failed, code] = this.#output.slice(start, end).trim().split(' ');
    const lines = this.#output.slice(0, start).split('\n').filter(Boolean);
    this.#output = this.#output.slice(end + 1);
    const isNote = line => /^(WARNING|NOTICE|ERROR|DETAIL|HINT|CONTEXT|LINE \d|PL\/pgSQL|SQL (statement|function)|Process \d|\s+\^|\s*$)/.test(line);
    const { resolve, since } = this.#open;
    this.#open = undefined;
    resolve({ rows: lines.filter(line => !isNote(line)), refused: failed === 'true' ? code : undefined, text: lines.join(' '),
      warnings: lines.filter(line => line.startsWith('WARNING')).length, ms: Date.now() - since });
  }

  /** Sends one statement and resolves when it is finished, also if the database refused it. */
  step(sql, seconds = 10) {
    if (this.#open) throw Error(this.name + ' is still busy.');
    let answered;
    this.#last = new Promise(resolve => { answered = resolve; });
    return new Promise((resolve, reject) => {
      const mark = `~${this.name}${++this.#steps}~`;
      const limit = setTimeout(reject, seconds * 1_000, Error(`${this.name} is not finished after ${seconds} seconds.`));
      const end = settle => value => { clearTimeout(limit); answered(); settle(value); };
      this.#open = { mark, resolve: end(resolve), reject: end(reject), since: Date.now() };
      this.psql.stdin.write(`${sql}\n\\echo ${mark} :ERROR :LAST_ERROR_SQLSTATE\n`);
    });
  }

  /** Undoes what a test left open. A device that still waits for another one gets its turn once that one has done the same. */
  async leave() { await this.#last; await this.step('rollback;'); }

  /** The same for a statement that has to succeed and has to record what it earns. Returns its first line. */
  async run(sql, seconds) {
    const answer = await this.step(sql, seconds);
    // A step can hold several statements, and psql only tells how the last one ended.
    if (answer.refused || answer.warnings || /(^|\s)ERROR:/.test(answer.text)) throw Error(`${this.name}: ${answer.text}`);
    return answer.rows[0];
  }

  /** A study save. Its time is what the app remembers of it. */
  async study(sql) { const time = await this.run(sql); this.saves.push(time); return time; }

  /** Without a time zone it is a version before v1.2.6. */
  async signIn(n, zone) {
    const headers = zone ? JSON.stringify({ 'x-time-zone': zone }) : '';
    await this.run(`reset role; set statement_timeout = '8s'; set role authenticated;
      select set_config('request.jwt.claim.sub','${student(n)}',false), set_config('request.headers','${headers}',false) \\g /dev/null`);
  }

  /** Works without a student, as maintenance does. */
  maintain() { return this.run("reset role; reset statement_timeout; select set_config('request.jwt.claim.sub','',false) \\g /dev/null"); }
  /** Ends the session, also one that hangs. */
  close() {
    this.psql.removeAllListeners('close');
    this.psql.stdin.end('\\q\n');
    setTimeout(() => this.psql.kill(), 2_000).unref();
  }
}

/** Goes as far as a commit can go before it is visible: everything is recorded, and the lock of the account is held. */
export const lastStep = 'set constraints all immediate;';

/** Resolves once this device waits for another one. */
export async function waits(observer, device) {
  for (const end = Date.now() + 5_000; Date.now() < end; await pause(5)) {
    if (await observer.run(`select cardinality(pg_blocking_pids(${device.id})) > 0;`) === 't') return;
  }
  throw Error(`${device.name} does not wait for another device.`);
}

/** Resolves once this device waits for the lock of its account, and for nothing else. PostgreSQL shows a lock on one number, like that one,
 *  as kind 1, and a lock on two numbers, like that of the log below, as kind 2. */
export async function waitsForAccount(observer, device) {
  for (const end = Date.now() + 5_000; Date.now() < end; await pause(5)) {
    if (await observer.run(`select exists (select from pg_locks where pid = ${device.id} and locktype = 'advisory' and objsubid = 1 and not granted);`) === 't') return;
  }
  throw Error(`${device.name} does not wait for the lock of its account.`);
}

/** Goes through the steps of several devices in this order. A step that has to wait for another device is left waiting, and its device
 *  does the rest as soon as it can. Returns the answers, in the order of the steps. */
export async function interleave(observer, steps) {
  const working = new Map(), answers = [];
  for (const [i, [device, sql]] of steps.entries()) {
    const { rest } = working.get(device) ?? {}, now = { open: true };
    now.rest = Promise.resolve(rest).then(() => device.step(sql)).then(answer => { answers[i] = answer; }).finally(() => { now.open = false; });
    working.set(device, now);
    // Everybody has finished or waits. Only then comes the next step, so the same steps always meet in the same way.
    for (const [{ id }, work] of working) while (work.open && await observer.run(`select cardinality(pg_blocking_pids(${id})) = 0;`) === 't') await pause(1);
  }
  await Promise.all([...working.values()].map(({ rest }) => rest));
  return answers;
}

export async function devices(...names) {
  return Promise.all(names.map(async name => { const device = new Device(name); device.id = await device.run('select pg_backend_pid();'); return device; }));
}

// Made-up records. Items from 100 on belong to the second subject of a student, from 200 on to the third.
const id = (kind, n, item = 0) => `${kind}0000000-0000-4000-9000-0000${String(n).padStart(4, '0')}${String(item).padStart(4, '0')}`;
export const student = n => id(0, n), subject = (n, item = 0) => id(1, n, Math.floor(item / 100));
export const outcome = (n, item) => id(2, n, item), task = (n, item) => id(3, n, item), chapter = (n, item) => id(4, n, item), paper = (n, item) => id(5, n, item);
export const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const text = value => value ? `'${value}'` : 'null';
const now = "to_json(now())#>>'{}'";
const version = (table, row) => `(select version from public.${table} where id = '${row}')`;

/** What the app sends, each as one request. Every statement returns the time of its transaction. */
export const rate = (n, item, status = 'green', operation) => `select ${now} from public.set_syllabus_progress('${subject(n, item)}',null,'${outcome(n, item)}','${status}',
  (select version from public.user_syllabus_progress where custom_syllabus_node_id = '${outcome(n, item)}' and deleted_at is null),${text(operation)});`;
export const removeNode = (n, node) => `select ${now} from public.soft_delete_custom_syllabus_node('${node}',${version('custom_syllabus_nodes', node)});`;
/** Turns an outcome into a chapter. */
export const changeNode = (n, node) => moveNode(n, node, null).replace("'learning_outcome'", "'topic'");
export const moveNode = (n, node, parent) => `select ${now} from public.update_custom_syllabus_node_if_version('${node}',${version('custom_syllabus_nodes', node)},${text(parent)},'learning_outcome',null,'Moved',null,0);`;
export const renameNode = (n, node) => `select ${now} from public.update_custom_syllabus_node_if_version('${node}',${version('custom_syllabus_nodes', node)},(select parent_id from public.custom_syllabus_nodes where id = '${node}'),
  (select node_type from public.custom_syllabus_nodes where id = '${node}'),null,'Renamed',null,0);`;
export const removeRating = (n, item) => `select ${now} from public.user_syllabus_progress rating, public.soft_delete_syllabus_progress(rating.id,rating.version) where rating.custom_syllabus_node_id = '${outcome(n, item)}' and rating.deleted_at is null;`;
export const addOutcomes = (n, items, parent) => `insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,parent_id,node_type,title) values ${
  items.map(item => `('${outcome(n, item)}','${student(n)}','${subject(n, item)}',${text(parent)},'learning_outcome','Made up')`).join()} returning ${now};`;
export const archive = (n, item, archived) => `select ${now} from public.set_user_subject_archived('${subject(n, item)}',${archived},${version('user_subjects', subject(n, item))});`;
export const removeSubject = (n, item) => `select ${now} from public.soft_delete_user_subject('${subject(n, item)}',${version('user_subjects', subject(n, item))});`;
export const addPaper = (n, item, operation, about = 0) => `insert into public.paper_attempts(id,user_id,user_subject_id,client_operation_id,score,max_marks) values ('${paper(n, item)}','${student(n)}','${subject(n, about)}',${operation ? text(operation) : 'gen_random_uuid()'},50,75) returning to_json(created_at)#>>'{}';`;
export const changePaper = (n, item) => `select ${now} from public.update_paper_attempt_if_version('${paper(n, item)}',${version('paper_attempts', paper(n, item))},60,75,current_date);`;
export const removePaper = (n, item) => `select ${now} from public.soft_delete_paper_attempt('${paper(n, item)}',${version('paper_attempts', paper(n, item))});`;

export const finishTask = (n, item, done = true) => `select ${now} from public.set_planner_completion('${task(n, item)}',${version('calendar_events', task(n, item))},${done});`;

/** An account with these outcomes in up to three subjects, chapters as { chapter: outcomes }, earlier study days up to yesterday in this
 *  zone, and planner tasks: 1 to 99 without a subject, 101 to 199 in the first one, and so on. Outcomes can have ratings from two days ago,
 *  `confident` or `unsure`. What the account had earned by then is named too, because it is no news any more. */
export const account = (n, { outcomes = [], chapters = {}, days = 0, zone = 'UTC', tasks = [], confident = [], unsure = [], earned = [] } = {}) => {
  const parent = item => Object.keys(chapters).find(key => chapters[key].includes(item));
  const rows = [...Object.keys(chapters).map(key => `('${chapter(n, key)}'::uuid,'${student(n)}'::uuid,'${subject(n, key)}'::uuid,null::uuid,'topic','Made up')`),
    ...outcomes.map(item => `('${outcome(n, item)}','${student(n)}','${subject(n, item)}',${parent(item) ? `'${chapter(n, parent(item))}'` : 'null'},'learning_outcome','Made up')`)];
  return `begin;
insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values ('${student(n)}','order${n}@example.test','authenticated','authenticated','{"provider":"email","providers":["email"]}','{}',now(),now());
insert into public.user_subjects(id,user_id,catalogue_subject_id) select ('${subject(n).slice(0, -4)}'||lpad((place-1)::text,4,'0'))::uuid,'${student(n)}',id from (select id, row_number() over (order by id) as place from public.catalogue_subjects) c where place <= 3;
${rows.length ? `insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,parent_id,node_type,title) values ${rows.join()};` : ''}
${tasks.length ? `insert into public.calendar_events(id,user_id,user_subject_id,event_type,source_entity_type,title,start_at) values ${
    tasks.map(item => `('${task(n, item)}','${student(n)}',${item < 100 ? 'null' : `'${subject(n, item - 100)}'`},'other','task','Made up',now())`).join()};` : ''}
${[...confident, ...unsure].length ? `insert into public.user_syllabus_progress(user_id,user_subject_id,custom_syllabus_node_id,confidence_status,last_reviewed_at) values ${
    [...confident, ...unsure].map(item => `('${student(n)}','${subject(n, item)}','${outcome(n, item)}','${confident.includes(item) ? 'green' : 'amber'}',now()-interval '2 days')`).join()};` : ''}
${earned.map(code => `insert into public.user_milestones(user_id,milestone_code,achieved_at) values ('${student(n)}','${code}',now()-interval '2 days');`).join('\n')}
${days ? `insert into public.activity_events(user_id,event_type,entity_type,study_date,occurred_at) select '${student(n)}','study_day','made up',(now() at time zone '${zone}')::date-i,now()-i*interval '1 day' from generate_series(1,${days}) i;` : ''}
commit;`;
};

const watched = ['user_subjects', 'custom_syllabus_nodes', 'user_syllabus_progress', 'paper_attempts', 'calendar_events', 'activity_events', 'user_milestones'];
/** Writes down every committed change of a row: before and after, the server's time, and the time zone of the request. Study days and
 *  achievements are left out, unless the test itself has put them there. Each change gets its place in the order at its commit, when all
 *  its other work is done. The log has a lock of its own for that and keeps it until the change is visible. So this is the real order,
 *  whatever the functions under test do, and none of them ever waits for the log. */
export const startLog = `create schema test_order;
create table test_order.log(line bigserial, change xid8 default pg_current_xact_id(), at timestamptz default now(), student uuid, own boolean, zone text, kind text, before jsonb, record jsonb);
create table test_order.change(id xid8 primary key default pg_current_xact_id(), place bigserial);
create function test_order.note() returns trigger language plpgsql security definer set search_path = '' as $$ begin
  if tg_table_name in ('activity_events','user_milestones') and (select auth.uid()) is not null then return null; end if;
  -- Not even the last step of a test, which finishes everything else, may finish the log before the commit.
  set constraints test_order.finish deferred;
  insert into test_order.log(student, own, zone, kind, before, record) values (new.user_id, (select auth.uid()) is not null,
    nullif(current_setting('request.headers', true), '')::json ->> 'x-time-zone', tg_table_name, case tg_op when 'UPDATE' then to_jsonb(old) end, to_jsonb(new)); return null; end $$;
create function test_order.finish() returns trigger language plpgsql security definer set search_path = '' as $$ begin
  perform pg_advisory_xact_lock(26, hashtext(new.student::text));
  insert into test_order.change default values on conflict do nothing; return null; end $$;
create constraint trigger finish after insert on test_order.log deferrable initially deferred for each row execute function test_order.finish();
${watched.map(table => `create constraint trigger zz_test_order after insert or update on public.${table} deferrable initially deferred for each row execute function test_order.note();`).join('\n')}`;
export const stopLog = `${watched.map(table => `drop trigger if exists zz_test_order on public.${table};`).join('\n')}\ndrop schema if exists test_order cascade;`;
export const emptyLog = 'truncate test_order.log, test_order.change;';

const DAY = 86_400_000, toDay = date => Date.parse(date) / DAY;
/** The date somewhere, from JavaScript's own calendar. Without a zone that exists it is the date in UTC. */
export function dateIn(zone, at) {
  // A made-up zone with a fixed distance, written as PostgreSQL reads it: west is positive. A test uses it to choose its midnight.
  const [, sign, ...parts] = /^XXX([-+])(\d+):(\d+):(\d+)$/.exec(zone ?? '') ?? [];
  if (sign) return new Date(Date.parse(at) + (sign === '-' ? 1 : -1) * parts.reduce((sum, part) => sum * 60 + Number(part), 0) * 1_000).toISOString().slice(0, 10);
  // Swedish dates look like 2026-12-31.
  const show = timeZone => new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short' }).format(new Date(at));
  try { return show(zone || 'UTC'); } catch { return show('UTC'); }
}

/** Rows of dates without a gap, oldest first. */
const rowsOf = dates => [...new Set(dates)].sort().reduce((rows, date) => {
  if (rows.length && toDay(date) === toDay(rows.at(-1).at(-1)) + 1) rows.at(-1).push(date); else rows.push([date]);
  return rows;
}, []);
/** What a summary has to say about these study days. A streak is alive through the day after its last one. */
export function streaks(dates, today) {
  const rows = rowsOf(dates), all = rows.flat(), last = length => all.filter(date => toDay(date) > toDay(today) - length && date <= today).length;
  return { today, current: rows.find(row => toDay(row.at(-1)) >= toDay(today) - 1)?.length ?? 0, best: Math.max(0, ...rows.map(row => row.length)), total: all.length,
    days: all.filter(date => toDay(date) > toDay(today) - 30), last7: last(7), last30: last(30) };
}
/** The same from the answer of the database, with the last days counted as the app does it. */
export function told({ today, current, best, total, days }) {
  const last = length => Array.from({ length }, (_, i) => new Date(Date.parse(today) - i * DAY).toISOString().slice(0, 10)).filter(date => days.includes(date)).length;
  return { today, current, best, total, days, last7: last(7), last30: last(30) };
}

const live = record => record && !record.deleted_at;
const studied = (record, { user_subjects = {} }) => live(user_subjects[record.user_subject_id]) && !user_subjects[record.user_subject_id].is_archived;

const imported = record => record.client_operation_id?.[14] === '8';
/** What was done, whatever it was done to. The table in docs/MOTIVATION.md says which of it is study. */
const kinds = {
  user_syllabus_progress: (before, record) => record.confidence_status && record.confidence_status !== before?.confidence_status && (before || !imported(record)),
  paper_attempts: (before, record) => !before && !imported(record),
  calendar_events: (before, record) => before && !before.completed_at && record.completed_at,
};
/** What a change does and takes back again doesn't count. */
const stands = { user_syllabus_progress: saved => saved.confidence_status, paper_attempts: () => true, calendar_events: saved => saved.completed_at };
const canBeStudy = ({ kind, before, record }) => Boolean(kinds[kind]?.(before, record));
/** Whether it counts: only in a subject, and on an outcome, that the student still has. `state` holds the records as they are after the whole change. */
export function isStudy(row, state) {
  const saved = state[row.kind]?.[row.record.id], node = state.custom_syllabus_nodes?.[saved?.custom_syllabus_node_id];
  return Boolean(canBeStudy(row) && live(saved) && stands[row.kind](saved) && (row.kind !== 'user_syllabus_progress' || live(node) && node.node_type === 'learning_outcome')
    && (studied(saved, state) || row.kind === 'calendar_events' && !saved.user_subject_id));
}

/** The rules of docs/MOTIVATION.md for the records and study days of one student, written down a second time and on purpose without SQL. */
export function reached(state, dates = []) {
  const { custom_syllabus_nodes = {}, user_syllabus_progress = {}, paper_attempts = {} } = state;
  const green = new Set(Object.values(user_syllabus_progress).filter(row => live(row) && row.confidence_status === 'green').map(row => row.custom_syllabus_node_id));
  const outcomes = Object.values(custom_syllabus_nodes).filter(node => live(node) && node.node_type === 'learning_outcome' && studied(node, state));
  const above = node => live(custom_syllabus_nodes[node?.parent_id]) ? custom_syllabus_nodes[node.parent_id] : undefined;
  const chapterOf = node => above(node)?.node_type === 'subtopic' ? above(above(node)) : above(node);
  const complete = (kind, group) => [...new Set(outcomes.map(group).filter(Boolean))].filter(key => outcomes.every(node => group(node) !== key || green.has(node.id))).map(key => `${kind}:${key}`);
  const goals = (kind, count, steps) => steps.filter(step => count >= step).map(step => `${kind}:${step}`);
  return [...goals('outcomes', outcomes.filter(node => green.has(node.id)).length, [1, 10, 25, 50, 100]),
    ...goals('papers', Object.values(paper_attempts).filter(row => live(row) && studied(row, state)).length, [1, 5, 10, 25]),
    ...goals('streak', Math.max(0, ...rowsOf(dates).map(row => row.length)), [7, 14, 30, 60, 100]),
    ...complete('chapter', node => chapterOf(node)?.id), ...complete('subject', node => node.user_subject_id)];
}

/** Every study day with the time of the save that made it, and every achievement with the time of the change after which it was true for
 *  the first time. `idle` counts the saves that would have been study if their subject and outcome had been active. */
export async function expected(observer, n) {
  const changes = JSON.parse(await observer.run(`select coalesce(json_agg(json_build_object('at', at, 'own', own, 'zone', zone, 'rows', rows) order by place), '[]') from (
    select place, min(at) as at, bool_and(own) as own, min(zone) as zone, json_agg(json_build_object('kind', kind, 'before', before, 'record', record) order by line) as rows
    from test_order.log join test_order.change on change.id = log.change where student = '${student(n)}' group by place) c;`));
  const state = {}, days = {}, achievements = {};
  let idle = 0;
  for (const { at, own, zone, rows } of changes) {
    // What the test has put there.
    for (const { kind, record } of rows) {
      if (kind === 'activity_events') { if (record.entity_type === 'made up') days[record.study_date] = record.occurred_at; }
      else if (kind === 'user_milestones') achievements[record.milestone_code] = record.achieved_at;
      else (state[kind] ??= {})[record.id] = record;
    }
    if (!own) continue;
    if (rows.some(row => isStudy(row, state))) days[dateIn(zone, at)] ??= at;
    else if (rows.some(canBeStudy)) idle++;
    for (const code of reached(state, Object.keys(days))) achievements[code] ??= at;
  }
  return { days, achievements, idle };
}
/** What the database has recorded. Two saves that couldn't take turns may both have stored a date. */
export const recorded = async (observer, n) => JSON.parse(await observer.run(`select coalesce(json_object_agg(milestone_code, achieved_at), '{}') from public.user_milestones where user_id = '${student(n)}';`));
export const recordedDays = async (observer, n) => JSON.parse(await observer.run(`select coalesce(json_object_agg(study_date, at), '{}') from (
  select study_date, min(occurred_at) as at from public.activity_events where user_id = '${student(n)}' and event_type = 'study_day' group by study_date) d;`));
