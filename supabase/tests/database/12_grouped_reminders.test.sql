begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

create function pg_temp.student(n int) returns uuid language sql immutable as
$$ select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
-- Tasks with a reminder that became due some seconds ago.
create function pg_temp.add_tasks(n int, titles text[], seconds_ago int default 60) returns void language sql as $$
  insert into public.calendar_events(user_id,event_type,source_entity_type,title,start_at,reminder_minutes)
  select pg_temp.student(n),'other','task',t,now()+interval '15 minutes'-make_interval(secs=>seconds_ago),15 from unnest(titles) t
$$;
create function pg_temp.add_student(n int, devices text[], titles text[]) returns void language plpgsql as $$
begin
  insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  values (pg_temp.student(n),'group'||n||'@example.test','authenticated','authenticated',
    '{"provider":"email","providers":["email"]}','{}',now(),now());
  update public.notification_preferences set push_enabled=true where user_id=pg_temp.student(n);
  perform public.manage_push_device('register',pg_temp.student(n),null,
    encode(sha256(convert_to(n||d,'UTF8')),'hex'),repeat('X',150),d) from unnest(devices) d;
  perform pg_temp.add_tasks(n,titles);
end $$;

create temp view device as select id,user_id,device_label as label from private.push_devices;
create temp view item as
select x.*,e.title as task,d.label from private.notification_deliveries x
join public.notifications n on n.id=x.notification_id join device d on d.id=x.push_device_id
join public.calendar_events e on n.dedupe_key='study/'||encode(sha256(convert_to(
  'event/'||e.id::text||'/'||extract(epoch from e.start_at)::text,'UTF8')),'hex');
create temp table alert(delivery uuid,lease uuid,device uuid,token text,seconds int);
grant select on device,item to service_role;
grant select,insert,delete on alert to service_role;

-- The Edge function calls both with this role, so the tests do too.
create function pg_temp.next_alerts() returns int language plpgsql as $$
begin
  set local role service_role;
  delete from alert;
  insert into alert select * from public.claim_push_deliveries();
  reset role;
  return (select count(*) from alert);
end $$;
create function pg_temp.answer(p_label text,p_result text) returns boolean language plpgsql as $$
declare done boolean;
begin
  set local role service_role;
  select public.finish_push_delivery(a.delivery,a.lease,p_result) into strict done
    from alert a join device d on d.id=a.device where d.label=p_label;
  reset role;
  return done;
end $$;
create function pg_temp.state(p_label text) returns text language sql as $$
  select string_agg(task||' '||status,', ' order by task) from item where label=p_label
$$;

select pg_temp.add_student(1,array['Phone','Tablet'],array['Algebra','Essay','Vocabulary']);
select pg_temp.add_student(2,array['Laptop'],array['Cells','Waves']);

-- One alert for everything that waits
select is(private.prepare_reminders(now()),8,'one delivery for each reminder and device');
select is(pg_temp.next_alerts(),3,'one alert for each device, however many reminders wait');
select is((select count(*) from item where status<>'pending')::int,0,'nothing counts as sent before the push service answers');
select is((select count(*)||' reminders, '||count(distinct lease_id)||' leases, '||sum(attempt_count)||' attempts' from item
  where lease_until>now()),'8 reminders, 3 leases, 3 attempts','an alert holds all its reminders and uses one attempt');
select is((select count(distinct i.user_id) from item i group by i.lease_id order by 1 desc limit 1)::int,1,
  'an alert never mixes students');
select is((select count(*) from public.claim_push_deliveries())::int,0,'a second worker gets nothing while alerts are in flight');

-- A lease only answers for its own alert
select ok(not public.finish_push_delivery(p.delivery,l.lease,'accepted'),'the lease of another device is refused')
  from alert p,alert l where p.device=(select id from device where label='Phone') and l.device=(select id from device where label='Laptop');
select ok(not public.finish_push_delivery(delivery,gen_random_uuid(),'accepted'),'an unknown lease is refused') from alert;
select throws_ok('select public.finish_push_delivery(gen_random_uuid(),gen_random_uuid(),''sent'')','22023',null,'an unknown result is refused');
select is((select count(*) from item where status<>'pending' or lease_until is null)::int,0,'refused answers change nothing');

-- A failed alert and an accepted one, on two devices of the same student
select ok(pg_temp.answer('Phone','retry'),'the phone could not be reached');
select is((select string_agg(status||' '||attempt_count,', ' order by attempt_count desc) from item where label='Phone'),
  'pending 1, pending 0, pending 0','every reminder keeps waiting and only the carrier used an attempt');
select is((select count(*) from item where label='Phone' and next_attempt_at>now())::int,1,'only the carrier waits longer');
select ok(pg_temp.answer('Tablet','accepted'),'the tablet was reached');
select is(pg_temp.state('Tablet'),'Algebra sent, Essay sent, Vocabulary sent','an accepted alert covers all reminders on that device');
select is((select count(distinct sent_at) from item where label='Tablet')::int,1,'they share the time of that alert');
select is(pg_temp.state('Phone'),'Algebra pending, Essay pending, Vocabulary pending','but not on the other device');
select is(pg_temp.state('Laptop'),'Cells pending, Waves pending','and not for another student');
select ok(not pg_temp.answer('Tablet','accepted'),'the same answer counts once');

-- The next try, and a reminder that becomes due meanwhile
create temp table first_try as select a.* from alert a join device d on d.id=a.device where d.label='Phone';
select is(pg_temp.next_alerts(),1,'only the phone is tried again');
select is((select count(*) from item i join alert a on a.lease=i.lease_id)::int,3,'the new alert also covers the reminder that failed before');
select isnt((select delivery from alert),(select delivery from first_try),'another reminder carries it');
select ok(not public.finish_push_delivery(delivery,lease,'accepted'),'a late answer to the first try is refused') from first_try;
select pg_temp.add_tasks(1,array['Late'],0);
select private.prepare_reminders(now());
select ok(pg_temp.answer('Phone','accepted'),'the phone was reached');
select is(pg_temp.state('Phone'),'Algebra sent, Essay sent, Late pending, Vocabulary sent',
  'a reminder that became due after the claim is not covered');
select is(pg_temp.next_alerts(),0,'a device rests after an alert');
update private.notification_deliveries set sent_at=sent_at-interval '3 minutes' where status='sent';
select is(pg_temp.next_alerts(),2,'the later reminder gets its own alert on both devices');
select is((select string_agg(i.task,', ') from item i join alert a on a.lease=i.lease_id),'Late, Late','and nothing is announced twice');

-- A worker that stopped, and a task completed in the meantime
-- Which of two equal reminders carries an alert is random, so these tests ask for it.
create function pg_temp.carrier(p_label text) returns text language sql as $$
  select task from item where label=p_label and lease_id is not null and attempt_count>0 $$;
create temp table stopped as select id,lease_id,task from item where task=pg_temp.carrier('Laptop');
update private.notification_deliveries set lease_until=now() where id in (select id from item where label='Laptop');
update public.calendar_events set completed_at=now() where user_id=pg_temp.student(2) and title<>(select task from stopped);
select is(pg_temp.next_alerts(),1,'reminders of a stopped worker are free after its lease');
select is((select string_agg(i.task,', ') from item i join alert a on a.lease=i.lease_id),(select task from stopped),'a completed task is left out');
select ok(not public.finish_push_delivery(id,lease_id,'accepted'),'the stopped worker cannot answer for a reminder that was claimed again') from stopped;
select ok(pg_temp.answer('Laptop','accepted'),'the laptop was reached');
select is((select string_agg(status,', ' order by status) from item where label='Laptop' and task<>(select task from stopped)),'pending',
  'a task completed before the new alert is not recorded as announced');

-- The other way round: the reminder that carried the alert was completed, and the answer comes late
select pg_temp.add_student(6,array['Watch'],array['Notes','Quiz']);
select private.prepare_reminders(now());
select pg_temp.next_alerts();
create temp table slow as select id,lease_id,task from item where task=pg_temp.carrier('Watch');
update private.notification_deliveries set lease_until=now() where id in (select id from item where label='Watch');
update public.calendar_events set completed_at=now() where user_id=pg_temp.student(6) and title=(select task from slow);
select is(pg_temp.next_alerts(),1,'the other reminder is claimed again');
select ok(public.finish_push_delivery(id,lease_id,'accepted'),'a late answer still counts for the reminder that carried the alert') from slow;
select is((select string_agg(status,', ' order by status) from item where label='Watch' and task<>(select task from slow)),'pending',
  'but not for a reminder that a newer alert covers');
select ok(pg_temp.answer('Watch','accepted'),'which gets its own answer');
select is((select count(*)||' tasks, '||count(completed_at)||' completed, '||count(deleted_at)||' deleted' from public.calendar_events
  where user_id in (pg_temp.student(1),pg_temp.student(2))),'6 tasks, 1 completed, 0 deleted','planner tasks stay as the student left them');

-- Settings are read again when an alert is claimed
select pg_temp.add_student(3,array['Desktop'],array['Verbs','Maps']);
select private.prepare_reminders(now());
update public.notification_preferences set quiet_hours_start=((now()-interval '1 hour') at time zone 'UTC')::time,
  quiet_hours_end=((now()+interval '1 hour') at time zone 'UTC')::time where user_id=pg_temp.student(3);
select is(pg_temp.next_alerts(),0,'quiet hours hold back the whole group');
update public.notification_preferences set quiet_hours_start=null,quiet_hours_end=null,task_reminders=false where user_id=pg_temp.student(3);
select is(pg_temp.next_alerts(),0,'a category that is off is not sent');
update public.notification_preferences set task_reminders=true,push_enabled=false where user_id=pg_temp.student(3);
select is(pg_temp.next_alerts(),0,'reminders that are off are not sent');
update public.notification_preferences set push_enabled=true where user_id=pg_temp.student(3);

-- Refused by the push service, then a subscription that no longer exists
select is(pg_temp.next_alerts(),1,'the desktop is tried');
select ok(pg_temp.answer('Desktop','rejected'),'the push service refused the alert');
select is((select string_agg(status,', ' order by status) from item where label='Desktop'),'failed, pending','only the carrier fails');
select is(pg_temp.next_alerts(),1,'the other reminder still gets its try');
select pg_temp.add_tasks(3,array['Rivers']);
select private.prepare_reminders(now());
select ok(pg_temp.answer('Desktop','expired'),'the subscription is gone');
select is((select count(*) from item where label='Desktop' and status='pending')::int,0,'nothing waits for a removed device');
select is((select is_active::text||' '||length(token) from private.push_devices where user_id=pg_temp.student(3)),'false 0',
  'the device is disconnected and its address erased');

-- Expiry
select pg_temp.add_student(4,array['Old phone'],array['Fresh']);
select pg_temp.add_tasks(4,array['Nearly expired'],570);
select private.prepare_reminders(now());
select is(pg_temp.next_alerts(),1,'one alert for an old and a new reminder');
select is((select seconds from alert),120,'the push service may hold it as long as the newer reminder allows');
select private.prepare_reminders(now()+interval '1 minute');
select is(pg_temp.state('Old phone'),'Fresh pending, Nearly expired pending','a reminder does not expire while its alert is in flight');
select ok(pg_temp.answer('Old phone','accepted'),'so the answer is still recorded');
select is(pg_temp.state('Old phone'),'Fresh sent, Nearly expired sent','for all of them');
select pg_temp.add_tasks(4,array['Too late'],570);
select private.prepare_reminders(now());
select private.prepare_reminders(now()+interval '1 minute');
select is((select status||' '||last_error_code from item where task='Too late'),'skipped expired','a waiting reminder still expires after ten minutes');

-- Every reminder keeps its three tries, so a longer outage is bridged as before
select pg_temp.add_student(5,array['Offline'],array['One','Two']);
select private.prepare_reminders(now());
create function pg_temp.keep_failing() returns int language plpgsql as $$
declare tries int := 0;
begin
  while pg_temp.next_alerts()>0 and tries<20 loop
    perform pg_temp.answer('Offline','retry');
    update private.notification_deliveries set next_attempt_at=now() where status='pending';
    tries := tries+1;
  end loop;
  return tries;
end $$;
select is(pg_temp.keep_failing(),6,'two reminders give six tries');
select is(pg_temp.state('Offline'),'One failed, Two failed','then both are given up');

-- The limit for one run counts devices
delete from auth.users where id in (select pg_temp.student(n) from generate_series(1,6) n);
select pg_temp.add_student(n,array['Device '||n],array['One','Two','Three']) from generate_series(101,125) n;
select private.prepare_reminders(now());
select is(pg_temp.next_alerts(),20,'one run serves twenty devices');
select ok(exists(select from alert where device not in (select id from device order by id limit 20)),
  'devices that waited equally long are picked at random, so that none is always last');
select is((select count(*) from item where lease_until>now())::int,60,'with all their reminders');
select is(pg_temp.next_alerts(),5,'the next run serves the rest');

-- Rights are those of the functions that were replaced
select is((select string_agg(r.rolname,', ' order by r.rolname) from pg_roles r where r.rolname in ('anon','authenticated','service_role')
  and has_function_privilege(r.oid,'public.claim_push_deliveries()','execute')
  and has_function_privilege(r.oid,'public.finish_push_delivery(uuid,uuid,text)','execute')),'service_role','only the server can claim and answer');
select ok(not has_function_privilege('service_role','private.prepare_reminders(timestamptz)','execute'),'only the scheduler prepares reminders');
select * from finish();
rollback;
