// Devices of made-up students as database sessions that stay open, so a test can place every step of every transaction.
// A reference model works out what has to be recorded, one committed change after the other, without any concurrency.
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

/** Resolves once this device waits for the lock of its account, and for nothing else. */
export async function waitsForAccount(observer, device) {
  for (const end = Date.now() + 5_000; Date.now() < end; await pause(5)) {
    if (await observer.run(`select wait_event_type = 'Lock' and wait_event = 'advisory' from pg_stat_activity where pid = ${device.id};`) === 't') return;
  }
  throw Error(`${device.name} does not wait for the lock of its account.`);
}

export async function devices(...names) {
  return Promise.all(names.map(async name => { const device = new Device(name); device.id = await device.run('select pg_backend_pid();'); return device; }));
}

// Made-up records. Items from 100 on belong to the second subject of a student, from 200 on to the third.
const id = (kind, n, item = 0) => `${kind}0000000-0000-4000-9000-0000${String(n).padStart(4, '0')}${String(item).padStart(4, '0')}`;
export const student = n => id(0, n), subject = (n, item = 0) => id(1, n, Math.floor(item / 100));
export const outcome = (n, item) => id(2, n, item), chapter = (n, item) => id(4, n, item), paper = (n, item) => id(5, n, item);
export const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const text = value => value ? `'${value}'` : 'null';
const now = "to_json(now())#>>'{}'";
const version = (table, row) => `(select version from public.${table} where id = '${row}')`;

/** What the app sends, each as one request. Every statement returns the time of its transaction. */
export const rate = (n, item, status = 'green', operation) => `select ${now} from public.set_syllabus_progress('${subject(n, item)}',null,'${outcome(n, item)}','${status}',
  (select version from public.user_syllabus_progress where custom_syllabus_node_id = '${outcome(n, item)}' and deleted_at is null),${text(operation)});`;
export const removeNode = (n, node) => `select ${now} from public.soft_delete_custom_syllabus_node('${node}',${version('custom_syllabus_nodes', node)});`;
export const moveNode = (n, node, parent) => `select ${now} from public.update_custom_syllabus_node_if_version('${node}',${version('custom_syllabus_nodes', node)},${text(parent)},'learning_outcome',null,'Moved',null,0);`;
export const renameNode = (n, node) => `select ${now} from public.update_custom_syllabus_node_if_version('${node}',${version('custom_syllabus_nodes', node)},(select parent_id from public.custom_syllabus_nodes where id = '${node}'),
  (select node_type from public.custom_syllabus_nodes where id = '${node}'),null,'Renamed',null,0);`;
export const removeRating = (n, item) => `select ${now} from public.user_syllabus_progress rating, public.soft_delete_syllabus_progress(rating.id,rating.version) where rating.custom_syllabus_node_id = '${outcome(n, item)}' and rating.deleted_at is null;`;
export const addOutcomes = (n, items, parent) => `insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,parent_id,node_type,title) values ${
  items.map(item => `('${outcome(n, item)}','${student(n)}','${subject(n, item)}',${text(parent)},'learning_outcome','Made up')`).join()} returning ${now};`;
export const archive = (n, item, archived) => `select ${now} from public.set_user_subject_archived('${subject(n, item)}',${archived},${version('user_subjects', subject(n, item))});`;
export const removeSubject = (n, item) => `select ${now} from public.soft_delete_user_subject('${subject(n, item)}',${version('user_subjects', subject(n, item))});`;
export const addPaper = (n, item) => `insert into public.paper_attempts(id,user_id,user_subject_id,client_operation_id,score,max_marks) values ('${paper(n, item)}','${student(n)}','${subject(n)}',gen_random_uuid(),50,75) returning to_json(created_at)#>>'{}';`;
export const changePaper = (n, item) => `select ${now} from public.update_paper_attempt_if_version('${paper(n, item)}',${version('paper_attempts', paper(n, item))},60,75,current_date);`;
export const removePaper = (n, item) => `select ${now} from public.soft_delete_paper_attempt('${paper(n, item)}',${version('paper_attempts', paper(n, item))});`;

/** An account with these outcomes in up to three subjects, chapters as { chapter: outcomes }, and earlier study days up to yesterday in this zone. */
export const account = (n, { outcomes = [], chapters = {}, days = 0, zone = 'UTC' } = {}) => {
  const parent = item => Object.keys(chapters).find(key => chapters[key].includes(item));
  const rows = [...Object.keys(chapters).map(key => `('${chapter(n, key)}'::uuid,'${student(n)}'::uuid,'${subject(n, key)}'::uuid,null::uuid,'topic','Made up')`),
    ...outcomes.map(item => `('${outcome(n, item)}','${student(n)}','${subject(n, item)}',${parent(item) ? `'${chapter(n, parent(item))}'` : 'null'},'learning_outcome','Made up')`)];
  return `begin;
insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values ('${student(n)}','order${n}@example.test','authenticated','authenticated','{"provider":"email","providers":["email"]}','{}',now(),now());
insert into public.user_subjects(id,user_id,catalogue_subject_id) select ('${subject(n).slice(0, -4)}'||lpad((place-1)::text,4,'0'))::uuid,'${student(n)}',id from (select id, row_number() over (order by id) as place from public.catalogue_subjects) c where place <= 3;
${rows.length ? `insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,parent_id,node_type,title) values ${rows.join()};` : ''}
${days ? `insert into public.activity_events(user_id,event_type,study_date,occurred_at) select '${student(n)}','study_day',(now() at time zone '${zone}')::date-i,now()-i*interval '1 day' from generate_series(1,${days}) i;` : ''}
commit;`;
};

const watched = ['user_subjects', 'custom_syllabus_nodes', 'user_syllabus_progress', 'paper_attempts', 'activity_events'];
/** Writes down every committed change of a row. It does so at the end of each commit, while the lock of the account is held, so the order is the real one. */
export const startLog = `create schema test_order;
create table test_order.log(place bigserial, change xid8 default pg_current_xact_id(), at timestamptz default now(), student uuid, own boolean, kind text, record jsonb);
create function test_order.note() returns trigger language plpgsql security definer set search_path = '' as $$ begin
  insert into test_order.log(student, own, kind, record) values (new.user_id, (select auth.uid()) is not null, tg_table_name, to_jsonb(new)); return null; end $$;
${watched.map(table => `create constraint trigger zz_test_order after insert or update on public.${table} deferrable initially deferred for each row execute function test_order.note();`).join('\n')}`;
export const stopLog = `${watched.map(table => `drop trigger if exists zz_test_order on public.${table};`).join('\n')}\ndrop schema if exists test_order cascade;`;

const longest = dates => {
  const all = new Set(dates.map(date => Date.parse(date) / 86_400_000));
  return Math.max(0, ...[...all].filter(day => !all.has(day - 1)).map(day => { let last = day; while (all.has(last + 1)) last++; return last - day + 1; }));
};

/** The rules of docs/MOTIVATION.md for the records of one student, written down a second time and on purpose without SQL. */
export function reached({ user_subjects = {}, custom_syllabus_nodes = {}, user_syllabus_progress = {}, paper_attempts = {}, activity_events = {} }) {
  const live = record => record && !record.deleted_at, studied = record => live(user_subjects[record.user_subject_id]) && !user_subjects[record.user_subject_id].is_archived;
  const green = new Set(Object.values(user_syllabus_progress).filter(row => live(row) && row.confidence_status === 'green').map(row => row.custom_syllabus_node_id));
  const outcomes = Object.values(custom_syllabus_nodes).filter(node => live(node) && node.node_type === 'learning_outcome' && studied(node));
  const above = node => live(custom_syllabus_nodes[node?.parent_id]) ? custom_syllabus_nodes[node.parent_id] : undefined;
  const chapterOf = node => above(node)?.node_type === 'subtopic' ? above(above(node)) : above(node);
  const complete = (kind, group) => [...new Set(outcomes.map(group).filter(Boolean))].filter(key => outcomes.every(node => group(node) !== key || green.has(node.id))).map(key => `${kind}:${key}`);
  const goals = (kind, count, steps) => steps.filter(step => count >= step).map(step => `${kind}:${step}`);
  return [...goals('outcomes', outcomes.filter(node => green.has(node.id)).length, [1, 10, 25, 50, 100]),
    ...goals('papers', Object.values(paper_attempts).filter(row => live(row) && studied(row)).length, [1, 5, 10, 25]),
    ...goals('streak', longest(Object.values(activity_events).filter(row => row.event_type === 'study_day').map(row => row.study_date)), [7, 14, 30, 60, 100]),
    ...complete('chapter', node => chapterOf(node)?.id), ...complete('subject', node => node.user_subject_id)];
}

/** Every achievement with the time of the change after which it was true for the first time. */
export async function expected(observer, n) {
  const changes = JSON.parse(await observer.run(`select coalesce(json_agg(json_build_object('at', at, 'own', own, 'rows', rows) order by place), '[]') from (
    select max(place) as place, min(at) as at, bool_and(own) as own, json_agg(json_build_object('kind', kind, 'record', record) order by place) as rows from test_order.log where student = '${student(n)}' group by change) c;`));
  const state = {}, list = {};
  for (const { at, own, rows } of changes) {
    for (const { kind, record } of rows) (state[kind] ??= {})[record.id] = record;
    if (own) for (const code of reached(state)) list[code] ??= at;
  }
  return list;
}
export const recorded = async (observer, n) => JSON.parse(await observer.run(`select coalesce(json_object_agg(milestone_code, achieved_at), '{}') from public.user_milestones where user_id = '${student(n)}';`));
