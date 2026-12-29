/**
 * An in-memory stand-in for the Supabase endpoints the app calls.
 *
 * Every request to `api` is answered inside the browser context, so these tests
 * need no account, key or database. They check what the interface does.
 * Row-level security, database functions and real sign-in stay covered by e2e/.
 *
 * SBH_SMOKE_SITE points the same tests at a deployed site, to check the exact files students get.
 * Its requests for study records are answered here too and never reach the hosted project.
 */
import type { Page, Request, Route } from '@playwright/test';
import catalogue from '../src/features/subjects/cambridge.json' with { type: 'json' };

const deployed = process.env.SBH_SMOKE_SITE;
if (deployed && !/^https:\/\/study-buddy(-hub|(-hub)?-[a-z0-9-]+-capscodes234s-projects)\.vercel\.app$/.test(deployed)) {
  throw Error('SBH_SMOKE_SITE must be the address of a Study Buddy Hub deployment, without a path.');
}
export const site = deployed ?? 'http://127.0.0.1:4173';
export const api = deployed ? 'https://rrvtqzjzzbidkrezqxbr.supabase.co' : 'http://127.0.0.1:54399';
export const credentials = { email: 'student@example.com', password: 'Fixture-only-1' };

// Rows mirror many tables, so the fixture deliberately leaves their columns open.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
type Tables = Record<string, Row[]>;

const pad = (n: number) => String(n).padStart(12, '0');
export const uid = (group: string, n = 0) => '00000000-0000-4' + group + '-8000-' + pad(n);
const owner = uid('001');
const stamp = '2026-01-05T08:00:00.000Z';
const base = { user_id: owner, created_at: stamp, updated_at: stamp, deleted_at: null, version: 1, client_operation_id: null };
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
/** Where this computer is, and the page too unless a test moves it. */
const home = Intl.DateTimeFormat().resolvedOptions().timeZone;

const user = {
  id: owner, aud: 'authenticated', role: 'authenticated', email: credentials.email,
  app_metadata: { provider: 'email' }, user_metadata: { display_name: 'Sample Student' }, identities: [], created_at: stamp,
};

function session() {
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return {
    access_token: [part({ alg: 'HS256', typ: 'JWT' }), part({ sub: owner, exp: expires, role: 'authenticated' }), 'fixture'].join('.'),
    refresh_token: 'fixture-refresh', token_type: 'bearer', expires_in: 3600, expires_at: expires, user,
  };
}

const catalogueRows = catalogue.subjects.map((item, i) => ({
  id: uid('100', i), code: item.code, slug: item.slug, name: item.name, is_active: true, description: null,
  qualification_id: uid('101'), created_at: stamp, updated_at: stamp,
}));

export function subjectRow(code: string, order: number): Row {
  const course = catalogueRows.find(row => row.code === code);
  return {
    ...base, id: uid('200', order), catalogue_subject_id: course.id, custom_subject_id: null, display_name_override: null,
    is_archived: false, sort_order: order, syllabus_version_id: null, catalogue_subjects: course, custom_subjects: null,
  };
}

/** Outcomes keep their chapter and position in the title, so a test can tell exactly what is on screen. */
export function syllabus(subject: string, chapters: { title: string; outcomes: number; stage?: string }[]): Tables {
  const nodes: Row[] = [];
  const progress: Row[] = [];
  let order = 0;
  const add = (type: string, parent: string | null, title: string, extra: Row = {}) => {
    const row = {
      ...base, id: uid('300', nodes.length + Number(subject.slice(-3)) * 10_000), user_subject_id: subject, parent_id: parent, node_type: type,
      title, node_code: null, description: null, sort_order: order++, source_type: 'manual', source_key: null, ...extra,
    };
    nodes.push(row);
    return row.id;
  };
  chapters.forEach((chapter, c) => {
    const id = add('topic', null, chapter.title);
    let parent = id;
    for (let i = 0; i < chapter.outcomes; i++) {
      if (chapter.outcomes > 8 && i % 8 === 0) parent = add('subtopic', id, chapter.title + ' part ' + (i / 8 + 1));
      const outcome = add('learning_outcome', parent, 'Outcome ' + (c + 1) + '.' + (i + 1) + ' in ' + chapter.title.toLowerCase(),
        { description: chapter.stage ? 'Stage: ' + chapter.stage : null });
      const status = [null, 'red', 'amber', 'green', 'green'][(c * 3 + i) % 5];
      if (status) progress.push({
        ...base, id: uid('310', progress.length + Number(subject.slice(-3)) * 10_000), user_subject_id: subject, custom_syllabus_node_id: outcome,
        syllabus_node_id: null, confidence_status: status, last_reviewed_at: stamp,
      });
    }
  });
  return { custom_syllabus_nodes: nodes, user_syllabus_progress: progress };
}

const topics = ['Quadratics', 'Functions', 'Coordinate geometry', 'Circular measure', 'Trigonometry', 'Series', 'Differentiation',
  'Integration', 'Algebra', 'Logarithms and exponentials', 'Further trigonometry', 'Further differentiation', 'Further integration',
  'Numerical solutions', 'Vectors', 'Differential equations', 'Complex numbers', 'Forces and equilibrium', 'Motion in a straight line',
  'Momentum', 'Newton’s laws of motion', 'Energy, work and power', 'Representation of data', 'Permutations and combinations',
  'Probability', 'Discrete random variables', 'The normal distribution', 'Sampling and estimation', 'Hypothesis tests'];

/** A returning student: three subjects, one of them with 29 chapters across three pages of the chapter list. */
export function returningStudent(): Tables {
  const subjects = [subjectRow('9709', 1), subjectRow('9702', 2), subjectRow('9618', 3)];
  const [maths, physics] = subjects.map(row => row.id);
  const main = syllabus(maths, topics.map((title, i) => ({ title, outcomes: i === 6 ? 120 : 4 + i % 9, stage: i < 9 ? 'AS' : 'A2' })));
  const second = syllabus(physics, [{ title: 'Kinematics', outcomes: 6 }, { title: 'Waves', outcomes: 5 }]);
  const outcome = main.custom_syllabus_nodes.find(row => row.node_type === 'learning_outcome');
  const chapter = main.custom_syllabus_nodes[0];
  const event = (n: number, title: string, offset: number, extra: Row = {}) => ({
    ...base, id: uid('400', n), user_subject_id: maths, title, description: null, event_type: 'other', source_entity_type: 'task',
    source_entity_id: null, start_at: day(offset) + 'T12:00:00.000Z', end_at: null, is_all_day: true, timezone: 'UTC', completed_at: null,
    custom_syllabus_node_id: null, priority: 1, reminder_enabled: true, reminder_minutes: null, ...extra,
  });
  const attempt = (n: number, name: string, score: number, offset: number) => ({
    ...base, id: uid('500', n), user_subject_id: maths, attempt_date: day(offset), component_name_snapshot: name, paper_code_snapshot: null,
    custom_component_id: null, syllabus_component_id: null, duration_minutes: 110, max_marks: 75, score, percentage: null, notes: null,
    paper_year: 2024, session: 'may_jun', variant: '12',
  });
  return {
    user_subjects: subjects,
    custom_syllabus_nodes: [...main.custom_syllabus_nodes, ...second.custom_syllabus_nodes],
    user_syllabus_progress: [...main.user_syllabus_progress, ...second.user_syllabus_progress],
    syllabus_notes: [{ ...base, id: uid('320'), user_subject_id: maths, custom_syllabus_node_id: outcome.id, syllabus_node_id: null,
      content: 'Complete the square first, then read the vertex from the form a(x + p)² + q.' }],
    chapter_deadlines: [{ ...base, id: uid('330'), user_subject_id: maths, custom_syllabus_node_id: chapter.id, syllabus_node_id: null,
      title_override: chapter.title, due_at: day(9) + 'T12:00:00.000Z', status: 'planned', reminder_enabled: true }],
    calendar_events: [
      event(1, 'Redo the vectors worksheet', -2, { priority: 2 }),
      event(2, 'Revise quadratics', 0, { custom_syllabus_node_id: outcome.id }),
      event(3, 'Integration practice', 1, { event_type: 'study', source_entity_type: 'study', is_all_day: false, timezone: 'UTC',
        start_at: day(1) + 'T16:30:00.000Z', end_at: day(1) + 'T17:15:00.000Z' }),
      event(4, 'Mathematics Paper 1', 24, { event_type: 'exam', source_entity_type: 'exam' }),
    ],
    paper_attempts: [attempt(1, 'Pure Mathematics 1', 58, -3), attempt(2, 'Pure Mathematics 1', 51, -17), attempt(3, 'Mechanics', 44, -30)],
    custom_components: [{ ...base, id: uid('510'), user_subject_id: maths, name: 'Pure Mathematics 1', paper_code: 'P1', total_marks: 75,
      duration_minutes: 110, weighting_percent: 60, display_order: 0 }],
    weekly_reflections: [],
  };
}

export type BackendOptions = {
  tables?: Tables;
  /** A new student still has the welcome dialog and no subjects. */
  onboarded?: boolean;
  /** Earlier study days, counted back from today: 1 is yesterday. Null stands for a database without study streaks. */
  studied?: number[] | null;
};

export class Backend {
  tables: Tables;
  calls: { method: string; path: string; body: Row | null }[] = [];
  /** Answers wait for this, so a test can act while a request is on its way. */
  gate: Promise<void> = Promise.resolve();
  /** Holds back one answer. What it says is decided when the request arrives, like on a slow connection. */
  holds: (request: Request) => Promise<void> | undefined = () => undefined;
  /** Return true to answer a request with a server error. */
  fails: (request: Request) => boolean = () => false;
  /** Return true to do what a request asks, but lose the answer on its way back. */
  loses: (request: Request) => boolean = () => false;
  /** Study days and achievements, each with the time of the save that brought it. Kept like the migration does. */
  days: Map<string, string> | null;
  milestones = new Map<string, string>();
  private clock = 0;
  private created = 0;

  constructor({ tables = {}, onboarded = true, studied = [] }: BackendOptions = {}) {
    this.days = studied && new Map(studied.map(ago => [this.date(home, ago), new Date(Date.now() - ago * 86_400_000).toISOString()]));
    this.tables = {
      user_subjects: [], custom_syllabus_nodes: [], user_syllabus_progress: [], syllabus_notes: [], chapter_deadlines: [],
      calendar_events: [], paper_attempts: [], custom_components: [], weekly_reflections: [], custom_subjects: [], syllabuses: [], syllabus_versions: [],
      ...tables,
      catalogue_subjects: catalogueRows,
      profiles: [{ user_id: owner, display_name: 'Sample Student', username: null, created_at: stamp, updated_at: stamp,
        onboarding_status: onboarded ? 'completed' : 'not_started', onboarding_completed_at: onboarded ? stamp : null }],
      notification_preferences: [{ user_id: owner, push_enabled: false, study_reminders: true, task_reminders: true, exam_reminders: true,
        deadline_reminders: true, daily_summary: false, overdue_digest: false, lead_minutes: 15, quiet_hours_start: null, quiet_hours_end: null,
        reminder_timezone: 'UTC' }],
    };
  }

  async attach(page: Page, { signedIn = true } = {}) {
    // Only the app's own files come from the network. Everything else is answered here or refused.
    await page.context().route(url => url.origin !== site, route =>
      new URL(route.request().url()).origin === api ? this.answer(route) : route.abort());
    if (signedIn) await page.addInitScript(([key, value]) => {
      if (!sessionStorage.getItem('fixture-seeded')) {
        localStorage.setItem(key, value);
        sessionStorage.setItem('fixture-seeded', '1');
      }
    }, ['sb-' + new URL(api).hostname.split('.')[0] + '-auth-token', JSON.stringify(session())]);
    return this;
  }

  private async answer(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const body = request.postDataJSON?.() ?? null;
    this.calls.push({ method, path: url.pathname, body });
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };
    const held = this.holds(request);
    const lost = this.loses(request);
    const zone = request.headers()['x-time-zone'];
    const reply = async (status: number, data?: unknown) => {
      await this.gate;
      await held;
      if (lost) return route.abort('connectionreset');
      // A page may close while its last requests are being answered.
      await route.fulfill({ status, headers, contentType: 'application/json', body: data === undefined ? '' : JSON.stringify(data) }).catch(() => undefined);
    };
    if (this.fails(request)) return reply(503, { message: 'Fixture failure' });
    if (url.pathname.startsWith('/auth/v1/')) return this.auth(url, method, body, reply);
    if (url.pathname.startsWith('/functions/v1/')) return reply(200, { publicKey: 'fixture', devices: [] });
    if (!this.days && url.pathname.endsWith('/study_summary')) return reply(404, { code: 'PGRST202', message: 'Could not find the function' });
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const result = this.rpc(url.pathname.slice('/rest/v1/rpc/'.length), body, this.now(), zone);
      return result === undefined ? reply(501, { message: 'Not part of this fixture: ' + url.pathname }) : reply(200, result);
    }
    const single = request.headers().accept?.includes('vnd.pgrst.object');
    const table = this.tables[url.pathname.slice('/rest/v1/'.length)];
    if (!table) return reply(404, { message: 'Unknown fixture table ' + url.pathname });
    if (method === 'POST') {
      const at = this.now();
      const added = [body].flat().map(row => ({ ...base, id: this.id(), created_at: at, ...this.defaults(url.pathname), ...row }));
      table.push(...added);
      if (url.pathname.endsWith('/paper_attempts')) this.study(at, zone);
      return reply(201, single ? added[0] : undefined);
    }
    let rows = table.filter(row => [...url.searchParams].every(([name, value]) => matches(row, name, value)));
    if (method === 'PATCH') {
      for (const row of rows) Object.assign(row, body);
    } else {
      const from = Number(url.searchParams.get('offset') ?? 0);
      rows = rows.slice(from, from + Number(url.searchParams.get('limit') ?? rows.length));
    }
    if (single) return rows.length === 1 ? reply(200, rows[0]) : reply(406, { code: 'PGRST116' });
    return reply(200, rows);
  }

  private auth(url: URL, method: string, body: Row, reply: (status: number, data?: unknown) => Promise<void>) {
    const action = url.pathname.slice('/auth/v1/'.length);
    if (action === 'token' && url.searchParams.get('grant_type') === 'password' &&
      (body.email !== credentials.email || body.password !== credentials.password)) {
      return reply(400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    }
    if (action === 'token') return reply(200, session());
    if (action === 'signup') return reply(200, { ...user, email: body.email });
    if (action === 'logout') return reply(204);
    return reply(200, action === 'user' ? user : {});
  }

  private id() { return uid('900', ++this.created); }

  private defaults(path: string): Row {
    if (path.endsWith('calendar_events')) return { completed_at: null, source_entity_id: null };
    if (path.endsWith('chapter_deadlines')) return { status: 'planned', syllabus_node_id: null };
    return {};
  }

  /** The time of one save. No two are the same, as on the server. */
  private now() {
    this.clock = Math.max(this.clock + 1, Date.now() * 1000);
    return new Date(Math.floor(this.clock / 1000)).toISOString().slice(0, -1) + String(this.clock % 1000).padStart(3, '0') + '+00:00';
  }

  /** The date in the zone that came with a request. */
  private date(zone = 'UTC', ago = 0) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(Date.now());
    return new Date(Date.parse(parts) - ago * 86_400_000).toISOString().slice(0, 10);
  }

  /** A save that counts as study. */
  private study(at: string, zone?: string) {
    const date = this.date(zone);
    if (this.days && !this.days.has(date)) this.days.set(date, at);
  }

  /** Study days in a row, oldest first. */
  private runs() {
    const runs: string[][] = [];
    for (const date of [...this.days.keys()].sort()) {
      const last = runs.at(-1);
      if (last && Date.parse(date) - Date.parse(last.at(-1)) === 86_400_000) last.push(date);
      else runs.push([date]);
    }
    return runs;
  }

  /** What the records show now, each with the time of the save that earned it. */
  private reached() {
    const found: [string, string][] = [];
    const count = (kind: string, goals: number[], times: string[]) => {
      for (const goal of goals) if (times.length >= goal) found.push([kind + ':' + goal, times[goal - 1]]);
    };
    const live = (table: string) => this.tables[table].filter(row => !row.deleted_at);
    const nodes = live('custom_syllabus_nodes');
    const outcomes = nodes.filter(row => row.node_type === 'learning_outcome').map(row => {
      const parent = nodes.find(item => item.id === row.parent_id);
      const rated = live('user_syllabus_progress').find(item => item.custom_syllabus_node_id === row.id && item.confidence_status === 'green');
      return { groups: ['subject:' + row.user_subject_id, 'chapter:' + (parent?.node_type === 'subtopic' ? parent.parent_id : parent?.id)],
        at: String(rated?.last_reviewed_at ?? '') };
    }).sort((a, b) => a.at < b.at ? -1 : 1);
    count('outcomes', [1, 10, 25, 50, 100], outcomes.flatMap(row => row.at || []));
    count('papers', [1, 5, 10, 25], live('paper_attempts').map(row => row.created_at).sort());
    for (const code of new Set(outcomes.flatMap(row => row.groups))) {
      const all = outcomes.filter(row => row.groups.includes(code));
      if (all[0].at) found.push([code, all.at(-1).at]);
    }
    for (const goal of [7, 14, 30, 60, 100]) {
      const [first] = this.runs().filter(run => run.length >= goal).map(run => run.slice(0, goal).map(date => this.days.get(date)).sort().at(-1)).sort();
      if (first) found.push(['streak:' + goal, first]);
    }
    return found;
  }

  private summary(zone?: string) {
    // An achievement is recorded once and keeps its time.
    for (const [code, at] of this.reached()) if (!this.milestones.has(code)) this.milestones.set(code, at);
    const runs = this.runs();
    const dates = runs.flat();
    return { today: this.date(zone), current: runs.find(run => run.at(-1) >= this.date(zone, 1))?.length ?? 0,
      best: Math.max(0, ...runs.map(run => run.length)), total: dates.length, days: dates.filter(date => date > this.date(zone, 30)),
      milestones: Object.fromEntries(this.milestones) };
  }

  /** All that one call stores carries the same time. */
  private rpc(name: string, p: Row, at: string, zone?: string): unknown {
    const row = (table: string, id: string) => this.tables[table].find(item => item.id === id);
    const change = (table: string, id: string, values: Row) => {
      const found = row(table, id);
      if (!found) return null;
      return Object.assign(found, values, { version: found.version + 1, updated_at: new Date().toISOString() });
    };
    const target = { user_subject_id: p?.p_user_subject_id, custom_syllabus_node_id: p?.p_custom_syllabus_node_id };
    const upsert = (table: string, values: Row) => {
      const found = this.tables[table].find(item => item.custom_syllabus_node_id === target.custom_syllabus_node_id && !item.deleted_at);
      if (found) return change(table, found.id, values);
      const created = { ...base, id: this.id(), created_at: at, syllabus_node_id: null, ...target, ...values };
      this.tables[table].push(created);
      return created;
    };
    const remove = { deleted_at: new Date().toISOString() };
    switch (name) {
      case 'study_summary': return this.summary(zone);
      case 'set_syllabus_progress': {
        const before = this.tables.user_syllabus_progress.find(item => item.custom_syllabus_node_id === target.custom_syllabus_node_id && !item.deleted_at);
        if (p.p_confidence_status && p.p_confidence_status !== before?.confidence_status) this.study(at, zone);
        return upsert('user_syllabus_progress', { confidence_status: p.p_confidence_status, last_reviewed_at: at });
      }
      case 'set_syllabus_note': return upsert('syllabus_notes', { content: p.p_content });
      case 'soft_delete_syllabus_note': return change('syllabus_notes', p.p_note_id, remove);
      case 'update_custom_syllabus_node_if_version':
        return change('custom_syllabus_nodes', p.p_node_id, { title: p.p_title, description: p.p_description });
      case 'soft_delete_custom_syllabus_node': return change('custom_syllabus_nodes', p.p_node_id, remove);
      case 'update_chapter_deadline_if_version':
        return change('chapter_deadlines', p.p_deadline_id, { due_at: p.p_due_at, status: p.p_status, reminder_enabled: p.p_reminder_enabled });
      case 'soft_delete_chapter_deadline': return change('chapter_deadlines', p.p_deadline_id, remove);
      case 'set_planner_completion':
        if (p.p_done && !row('calendar_events', p.p_id)?.completed_at) this.study(at, zone);
        return change('calendar_events', p.p_id, { completed_at: p.p_done ? at : null });
      case 'save_planner_event': return change('calendar_events', p.p_id, { title: p.p_title, description: p.p_notes, start_at: p.p_start,
        end_at: p.p_end, is_all_day: p.p_all_day, priority: p.p_priority, reminder_enabled: p.p_reminder, reminder_minutes: p.p_minutes,
        user_subject_id: p.p_subject, custom_syllabus_node_id: p.p_outcome });
      case 'soft_delete_calendar_event': return change('calendar_events', p.p_event_id, remove);
      case 'update_paper_attempt_if_version': return change('paper_attempts', p.p_attempt_id, { attempt_date: p.p_attempt_date,
        score: p.p_score, max_marks: p.p_max_marks, duration_minutes: p.p_duration_minutes, notes: p.p_notes });
      case 'soft_delete_paper_attempt': return change('paper_attempts', p.p_attempt_id, remove);
      case 'create_user_subject': {
        const course = catalogueRows.find(item => item.id === p.p_catalogue_subject_id);
        const created = { ...subjectRow(course.code, this.tables.user_subjects.length + 1), sort_order: p.p_sort_order ?? 0 };
        this.tables.user_subjects.push(created);
        return created;
      }
      case 'set_user_subject_archived': return change('user_subjects', p.p_subject_id, { is_archived: p.p_archived });
    }
  }
}

function matches(row: Row, name: string, value: string) {
  if (['select', 'order', 'offset', 'limit', 'columns', 'on_conflict'].includes(name)) return true;
  const actual = row[name] ?? null;
  if (value === 'is.null') return actual === null;
  if (value.startsWith('eq.')) return String(actual) === value.slice(3);
  if (value.startsWith('in.(')) return value.slice(4, -1).split(',').map(item => item.replace(/^"|"$/g, '')).includes(String(actual));
  throw new Error('Filter not part of this fixture: ' + name + '=' + value);
}
