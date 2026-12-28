// Reminder workers, students and devices at the same time. pgTAP can't show this, because it uses one session.
// Usage: node supabase/tests/reminder-race.mjs <local database container>
// It needs a database without accounts, uses made-up ones and removes them at the end.
// Stop a local reminder function first. The scheduler would call it, and it would take part.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import test from 'node:test';
import { promisify } from 'node:util';

const container = process.argv[2];
if (!/^supabase_db_[a-z0-9-]+$/.test(container ?? '')) throw Error('Name the local database container, for example supabase_db_study-buddy-hub');

class Session {
  constructor() {
    this.text = '';
    this.child = spawn('docker', ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-qAtX'], { stdio: ['pipe', 'pipe', 'ignore'] });
    this.child.stdout.setEncoding('utf8').on('data', chunk => { this.text += chunk; this.read(); });
    this.closed = new Promise(done => this.child.on('close', () => { this.waiting?.reject(Error('The session ended')); done(); }));
  }
  read() {
    const end = /^@end (\S+) ?(.*)\r?\n/m.exec(this.text);
    if (!end) return;
    const { resolve, reject } = this.waiting, answer = this.text.slice(0, end.index).trim();
    this.text = '';
    if (end[1] === '00000') resolve(answer);
    else reject(Error(`${end[1]} ${end[2]}`));
  }
  run(sql) {
    return new Promise((resolve, reject) => {
      this.waiting = { resolve, reject };
      this.child.stdin.write(`${sql};\n\\echo @end :SQLSTATE :LAST_ERROR_MESSAGE\n`);
    });
  }
  async rows(sql) { return JSON.parse(await this.run(`with t as (${sql}) select coalesce(json_agg(t),'[]') from t`)); }
  claim() { return this.rows('select delivery_id as delivery, lease, device from public.claim_push_deliveries()'); }
  finish(alert, result) { return this.run(`select public.finish_push_delivery('${alert.delivery}','${alert.lease}','${result}')`); }
  close() { this.child.stdin.end(); return this.closed; }
}

// Runs each statement in a session of its own, all at the same time, and fails if one of them does.
async function together(...calls) {
  const script = calls.map(call => `psql -U postgres -d postgres -qAtX -v ON_ERROR_STOP=1 -c "${call.role ?? 'select'}" -c "${call.sql}" || echo failed &`).join('\n');
  const { stdout, stderr } = await promisify(execFile)('docker', ['exec', container, 'sh', '-c', script + '\nwait']);
  assert.equal(stdout.trim(), '', stderr);
}

const setup = `
create schema race;
create table race.alert(lease uuid primary key,worker int,delivery uuid,device uuid,answer text,recorded boolean,claimed bigserial);
create table race.ended(lease uuid);
create table race.plan(goal int,stop timestamptz);
-- The sessions stop after a number of accepted alerts, not after a time, so a slow computer tests as much as a fast one.
create function race.running() returns boolean language sql as $$
  select (select count(*) from race.alert where recorded and answer='accepted')<goal and clock_timestamp()<stop from race.plan $$;
create table race.covered(lease uuid,delivery uuid,primary key(lease,delivery));

create function race.add_task(owner uuid) returns void language sql as $$
  insert into public.calendar_events(user_id,event_type,source_entity_type,title,start_at,reminder_minutes)
  values (owner,'other','task','Made up',now()+interval '15 minutes',15) $$;
create function race.add_device(owner uuid) returns void language sql as $$
  update public.notification_preferences set registration_start=null where user_id=owner;
  select public.manage_push_device('register',owner,null,encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),repeat('X',150),'Made up') $$;
create function race.add_student(devices int,tasks int) returns uuid language plpgsql as $$
declare owner uuid := gen_random_uuid();
begin
  insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
    values (owner,'race-'||owner||'@example.test','authenticated','authenticated','{"provider":"email","providers":["email"]}','{}',now(),now());
  update public.notification_preferences set push_enabled=true where user_id=owner;
  perform race.add_device(owner) from generate_series(1,devices);
  perform race.add_task(owner) from generate_series(1,tasks);
  return owner;
end $$;
-- Waits for a scheduler that happens to run at this moment, instead of doing nothing.
create function race.prepare() returns void language plpgsql as $$
begin
  perform pg_advisory_xact_lock(720261223);
  perform private.prepare_reminders(now());
end $$;
-- Lets the pause after an alert and the wait after a failed attempt pass at once.
create function race.pass_time() returns void language sql as $$
  update private.notification_deliveries set sent_at=sent_at-interval '3 minutes' where sent_at>now()-interval '2 minutes';
  update private.notification_deliveries x set next_attempt_at=now() from (select id from private.notification_deliveries
    where status='pending' and next_attempt_at>now() for update skip locked) w where w.id=x.id $$;

create procedure race.worker(number int) language plpgsql as $$
declare a race.alert; pick float;
begin
  while race.running() loop
    insert into race.alert(lease,worker,delivery,device) select c.lease,number,c.delivery_id,c.device from public.claim_push_deliveries() c;
    insert into race.covered select d.lease_id,d.id from private.notification_deliveries d
      join race.alert r on r.lease=d.lease_id where r.worker=number and r.answer is null;
    commit;
    for a in select * from race.alert where worker=number and answer is null loop
      pick := random();
      a.answer := case when pick<0.6 then 'accepted' when pick<0.8 then 'retry' when pick<0.9 then 'rejected' when pick<0.95 then 'expired' else 'stopped' end;
      if a.answer<>'stopped' then a.recorded := public.finish_push_delivery(a.delivery,a.lease,a.answer); end if;
      update race.alert set answer=a.answer,recorded=coalesce(a.recorded,false) where lease=a.lease;
      commit;
    end loop;
  end loop;
end $$;
create procedure race.scheduler() language plpgsql as $$
begin
  while race.running() loop
    perform race.prepare();
    commit;
    perform race.pass_time();
    commit;
    -- Ends some leases early, as if their worker had been too slow. It may still answer later.
    with w as (select d.id from private.notification_deliveries d
      where d.lease_id in (select lease_id from private.notification_deliveries where lease_until>now() group by 1 having random()<0.1)
      for update skip locked), e as (update private.notification_deliveries x set lease_until=now() from w where w.id=x.id returning x.lease_id)
    insert into race.ended select distinct lease_id from e;
    commit;
    if exists (select from private.notification_deliveries where lease_until>now() group by push_device_id having count(distinct lease_id)>1)
      then raise exception 'Two alerts in flight for one device'; end if;
    commit;
  end loop;
end $$;
create procedure race.students() language plpgsql as $$
declare owner uuid;
begin
  while race.running() loop
    select id into owner from auth.users order by random() limit 1;
    perform race.add_task(owner);
    commit;
    update public.calendar_events set completed_at=now() where id=(select id from public.calendar_events where completed_at is null order by random() limit 1);
    update public.notification_preferences set task_reminders=random()<0.9 where user_id=owner;
    commit;
    perform pg_sleep(0.004);
  end loop;
end $$;
create procedure race.devices() language plpgsql as $$
declare d record;
begin
  while race.running() loop
    select id,user_id into d from private.push_devices where is_active order by random() limit 1;
    perform public.manage_push_device('revoke',d.user_id,d.id);
    commit;
    perform race.add_device(d.user_id);
    commit;
    perform pg_sleep(0.05);
  end loop;
end $$;
-- Sends what is still due when all sessions have stopped.
create procedure race.send_rest() language plpgsql as $$
begin
  update private.notification_deliveries set lease_until=now() where lease_until>now();
  for round in 1..60 loop
    perform race.prepare(); -- Also gives up what has used its three attempts.
    perform race.pass_time();
    commit;
    insert into race.alert(lease,worker,delivery,device) select c.lease,-round,c.delivery_id,c.device from public.claim_push_deliveries() c;
    if not found then return; end if;
    insert into race.covered select lease_id,id from private.notification_deliveries where lease_until>now();
    commit;
    update race.alert set answer='accepted',recorded=public.finish_push_delivery(delivery,lease,'accepted') where worker=-round;
    commit;
  end loop;
  raise exception 'Reminders are left after 60 rounds';
end $$;
grant usage on schema race to service_role;
grant all on all tables in schema race to service_role;
grant all on all sequences in schema race to service_role`;

const count = (session, sql) => session.run(`select count(*) from ${sql}`).then(Number);
const states = (session, owner) => session.run(`select coalesce(string_agg(s||' '||n,', ' order by s),'') from (select status s,count(*) n
  from private.notification_deliveries where user_id='${owner}' group by 1) t`);

test('reminders with several sessions at once', { timeout: 90_000 }, async t => {
  const [admin, one, two, person] = [new Session, new Session, new Session, new Session];
  assert.equal(await admin.run('select count(*) from auth.users'), '0', 'This database holds accounts, so nothing was changed.');
  try {
    await admin.run(setup);
    for (const s of [admin, one, two, person]) await s.run("set statement_timeout='20s'");
    for (const s of [one, two]) await s.run('set role service_role');

    await t.test('a second worker gets nothing while the first one claims', async () => {
      for (let i = 0; i < 3; i++) await admin.run('select race.add_student(2,4)');
      await admin.run('select race.prepare()');
      await one.run('begin');
      const alerts = await one.claim();
      assert.equal(alerts.length, 6, 'one alert for each device');
      assert.deepEqual(await two.claim(), [], 'before the first worker has committed');
      await one.run('commit');
      assert.deepEqual(await two.claim(), [], 'and after it');
      assert.equal(await count(admin, "private.notification_deliveries where status='sent'"), 0, 'nothing is sent before an answer');
      const answers = await Promise.all([alerts.slice(0, 3), alerts.slice(3)].map(async (part, i) => {
        const results = [];
        for (const alert of part) results.push(await [one, two][i].finish(alert, 'accepted'));
        return results;
      }));
      assert.deepEqual(answers.flat(), Array(6).fill('t'));
      assert.equal(await count(admin, "private.notification_deliveries where status='sent'"), 24, 'six alerts covered all reminders');
    });

    await t.test('a late answer and a new claim never cover the same reminders twice', async () => {
      const late = async () => {
        const owner = await admin.run('select race.add_student(1,3)');
        await admin.run('select race.prepare()');
        const [alert] = await one.claim();
        await admin.run(`update private.notification_deliveries set lease_until=now() where lease_id='${alert.lease}'`);
        return { owner, alert };
      };
      const first = await late();
      await one.run('begin');
      assert.equal(await one.finish(first.alert, 'accepted'), 't');
      assert.deepEqual(await two.claim(), [], 'the answer is being saved');
      await one.run('commit');
      assert.deepEqual(await two.claim(), [], 'the answer is saved');
      assert.equal(await states(admin, first.owner), 'sent 3');

      const second = await late();
      await two.run('begin');
      const [again] = await two.claim();
      const waiting = one.finish(second.alert, 'accepted');
      await two.run('commit');
      assert.equal(await waiting, 'f', 'the new claim came first');
      assert.equal(await states(admin, second.owner), 'pending 3');
      assert.equal(await two.finish(again, 'accepted'), 't');
      assert.equal(await states(admin, second.owner), 'sent 3');
    });

    await t.test('disconnecting a device and saving its answer wait for each other', async () => {
      const inFlight = async () => {
        const owner = await admin.run('select race.add_student(1,3)');
        await admin.run('select race.prepare()');
        const [alert] = await one.claim();
        return { owner, alert, disconnect: `select public.manage_push_device('revoke','${owner}','${alert.device}')` };
      };
      const first = await inFlight();
      await person.run('begin');
      await person.run(first.disconnect);
      const waiting = one.finish(first.alert, 'accepted');
      await person.run('commit');
      assert.equal(await waiting, 'f', 'the device is gone');
      assert.equal(await states(admin, first.owner), 'skipped 3');

      const second = await inFlight();
      await one.run('begin');
      assert.equal(await one.finish(second.alert, 'accepted'), 't');
      const disconnecting = person.run(second.disconnect);
      await one.run('commit');
      await disconnecting;
      assert.equal(await states(admin, second.owner), 'sent 3');
      assert.equal(await count(admin, "private.push_devices where not is_active and token<>''"), 0, 'no address is kept');
    });

    await t.test('the device is locked before its reminders', async () => {
      const owner = await admin.run('select race.add_student(1,3)');
      await admin.run('select race.prepare()');
      const [alert] = await one.claim();
      const change = `select from private.push_devices where id='${alert.device}' for no key update`;
      await person.run('begin');
      await person.run(change);
      await one.run("set lock_timeout='300ms'");
      await assert.rejects(one.finish(alert, 'accepted'), /55P03/, 'an answer waits for the device');
      await one.run('set lock_timeout=0');
      await admin.run(`update private.notification_deliveries set lease_until=now() where lease_id='${alert.lease}'`);
      assert.deepEqual(await two.claim(), [], 'a claim leaves the device for the next run');
      await person.run('commit');
      assert.equal(await one.finish(alert, 'accepted'), 't');
      assert.equal(await states(admin, owner), 'sent 3');
    });

    await t.test('everything at once', async () => {
      await admin.run('delete from auth.users');
      await admin.run('select race.add_student(3,3) from generate_series(1,25)');
      const goal = 120;
      await admin.run(`insert into race.plan values (${goal},clock_timestamp()+interval '45 seconds')`);
      await together(...[0, 1, 2, 3, 4].map(i => ({ role: 'set role service_role', sql: `call race.worker(${i})` })),
        ...['scheduler', 'students', 'devices'].map(name => ({ sql: `call race.${name}()` })));

      await admin.run('call race.send_rest()');
      // An answer is in time while the lease of its alert lasts. After that, another alert may have been sent already.
      const accepted = "race.covered c join race.alert a on a.lease=c.lease and a.answer='accepted' and a.recorded";
      const inTime = `${accepted} and not exists(select from race.ended e where e.lease=a.lease)`;
      assert.equal(await count(admin, `${inTime} join race.covered c2 on c2.delivery=c.delivery join race.alert a2 on a2.lease=c2.lease and a2.claimed>a.claimed`), 0,
        'after an accepted alert, no other alert covers the same reminders');
      assert.equal(await count(admin, `${inTime} join private.notification_deliveries d on d.id=c.delivery and d.status<>'sent'`), 0,
        'an accepted alert counts for every reminder it covers');
      assert.equal(await count(admin, `private.notification_deliveries d where d.status='sent' and not exists(select from ${accepted} where c.delivery=d.id)`), 0,
        'no reminder counts as sent without an accepted alert');
      assert.equal(await count(admin, `(select c.lease from race.covered c join private.notification_deliveries d on d.id=c.delivery
        join race.alert a on a.lease=c.lease group by 1 having count(distinct d.user_id)>1 or bool_or(d.push_device_id<>a.device)) t`), 0,
        'an alert covers one student and one device');
      assert.equal(await count(admin, `private.notification_deliveries d join public.notifications n on n.id=d.notification_id
        join private.push_devices p on p.id=d.push_device_id and p.is_active
        join private.due_reminders(now()) r on r.owner_id=d.user_id and r.identity_key=n.dedupe_key where d.status='pending'`), 0, 'nothing that is due stays behind');
      const [numbers] = await admin.rows(`select count(*) filter (where a.answer='accepted' and a.recorded) as accepted,count(*) as alerts,
        count(*) filter (where e.lease is not null) as "leases ended early",count(*) filter (where e.lease is not null and a.answer='accepted' and a.recorded) as "late answers",
        (select count(*) from private.notification_deliveries where status='sent') as "reminders sent",
        (select count(*) from private.notification_deliveries) as reminders from race.alert a left join race.ended e on e.lease=a.lease`);
      t.diagnostic(JSON.stringify(numbers));
      assert.ok(numbers.accepted >= goal, 'enough alerts were handled in time');
      assert.ok(numbers.accepted < numbers['reminders sent'], 'alerts covered several reminders');
    });
  } finally {
    await Promise.all([one, two, person].map(s => s.close()));
    await admin.run('delete from auth.users');
    await admin.run('set client_min_messages=warning');
    await admin.run('drop schema if exists race cascade');
    await admin.close();
  }
});
