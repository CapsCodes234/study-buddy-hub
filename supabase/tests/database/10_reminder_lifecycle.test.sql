begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select ('00000000-0000-4000-8000-00000000000'||n)::uuid, 'reminders'||n||'@example.test',
  'authenticated','authenticated','{"provider":"email","providers":["email"]}','{}',now(),now()
from generate_series(1,2) n;

select ok(not has_function_privilege('authenticated','public.claim_push_deliveries()','execute'),
  'users cannot drain reminders');
select ok(not has_function_privilege('anon','public.claim_push_deliveries()','execute'),
  'anonymous dispatcher denied');
select ok(not has_function_privilege('authenticated','public.manage_push_device(text,uuid,uuid,text,text,text)','execute'),
  'browser cannot impersonate the Edge handler');
select ok(not has_column_privilege('authenticated','public.notification_preferences','last_push_test','update'),
  'test cooldown protected');
select ok(not private.reminder_allowed('23:00','22:00','07:00'),'evening quiet');
select ok(not private.reminder_allowed('02:00','22:00','07:00'),'overnight quiet');
select ok(private.reminder_allowed('07:00','22:00','07:00'),'quiet end exclusive');
select ok(not private.reminder_allowed('14:00','14:00','16:00'),'quiet start inclusive');
select is((select count(*)::int from public.notification_preferences where push_enabled),0,'opt-in required');

set local role service_role;
select public.manage_push_device('register','00000000-0000-4000-8000-000000000001',null,repeat('a',64),repeat('X',150),'Tablet');
select public.manage_push_device('register','00000000-0000-4000-8000-000000000001',null,repeat('b',64),repeat('Y',150),'Phone');
select public.manage_push_device('register','00000000-0000-4000-8000-000000000001',null,repeat('b',64),repeat('Y',155),'Phone');
select is(jsonb_array_length(public.manage_push_device('list','00000000-0000-4000-8000-000000000001')),2,
  'registration is idempotent and supports multiple devices');
select is(jsonb_array_length(public.manage_push_device('list','00000000-0000-4000-8000-000000000002')),0,
  'second user has no subscriptions');
select ok(not (public.manage_push_device('list','00000000-0000-4000-8000-000000000001')->0 ? 'token'),
  'list hides key material');
select throws_ok($$select public.manage_push_device('register','00000000-0000-4000-8000-000000000002',null,
  repeat('a',64),repeat('Z',100),'Other')$$,'23505',null,'cannot transfer another account device');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
set local role authenticated;
select throws_ok($$update public.notification_preferences set reminder_timezone='Unknown/Zone'$$,
  '23514',null,'reject invalid zones');
update public.notification_preferences set push_enabled=true,reminder_timezone='America/New_York' where user_id=auth.uid();
select is((select count(*)::int from public.notification_preferences),1,'preferences owner filtered');
insert into public.calendar_events(user_id,event_type,source_entity_type,title,start_at,reminder_minutes)
values (auth.uid(),'other','task','Synthetic',now()+interval '14 minutes',15);
reset role;
select is((select count(*)::int from public.notification_preferences where push_enabled),1,'second user untouched');
select is((select count(*)::int from private.due_reminders(now())),1,'lead time reached');
update public.notification_preferences set task_reminders=false where user_id=auth.uid();
select is((select count(*)::int from private.due_reminders(now())),0,'category opt out');
update public.notification_preferences set task_reminders=true where user_id=auth.uid();
select is(private.prepare_reminders(now()),2,'one record per device');
select is(private.prepare_reminders(now()),2,'repeat scheduler does not duplicate');
update public.calendar_events set completed_at=now() where title='Synthetic' and user_id=auth.uid();
select is((select count(*)::int from public.claim_push_deliveries()),0,'completed before dispatch');
update public.calendar_events set completed_at=null,start_at=now()+interval '1 day' where title='Synthetic' and user_id=auth.uid();
select is((select count(*)::int from public.claim_push_deliveries()),0,'rescheduled before dispatch');
update public.calendar_events set start_at=now()+interval '14 minutes' where title='Synthetic' and user_id=auth.uid();
update public.notification_preferences set push_enabled=false where user_id=auth.uid();
select is((select count(*)::int from public.claim_push_deliveries()),0,'master opt out before dispatch');
update public.notification_preferences set push_enabled=true where user_id='00000000-0000-4000-8000-000000000001';
set local role service_role;
create temp table claimed as select * from public.claim_push_deliveries();
select is((select count(*)::int from claimed),2,'two devices claimed');
select is((select count(*)::int from public.claim_push_deliveries()),0,'overlapping worker cannot reclaim leases');
select ok(not public.finish_push_delivery((select delivery_id from claimed limit 1),gen_random_uuid(),'accepted'),
  'stale worker cannot acknowledge');
select ok(public.finish_push_delivery(delivery_id,lease,'expired'),'expired response revokes device')
  from claimed where encrypted_token=repeat('X',150);
select ok(public.finish_push_delivery(delivery_id,lease,'retry'),'temporary failure gets backoff')
  from claimed where encrypted_token=repeat('Y',155);
select is((select count(*)::int from public.claim_push_deliveries()),0,'backoff respected');
select is(jsonb_array_length(public.manage_push_device('list','00000000-0000-4000-8000-000000000001')),1,'expired device removed from list');
reset role;
select is((select token from private.push_devices where not is_active limit 1),'','expired ciphertext erased');
update private.notification_deliveries set next_attempt_at=now() where status='pending' and user_id=auth.uid();
select ok(public.finish_push_delivery(delivery_id,lease,'accepted'),'successful retry')
  from public.claim_push_deliveries();
select is(private.prepare_reminders(now()),0,'accepted devices do not receive a replay');

update public.calendar_events set start_at='2027-03-14 12:00:00Z',is_all_day=true,reminder_minutes=0 where user_id=auth.uid();
select is((select count(*)::int from private.due_reminders('2027-03-14 13:00:00Z')),1,'9am after US DST transition');
select is((select count(*)::int from private.due_reminders('2027-03-14 13:11:00Z')),0,'stale alerts expire');
update public.notification_preferences set quiet_hours_start='22:00',quiet_hours_end='09:05' where user_id=auth.uid();
select is((select count(*)::int from private.due_reminders('2027-03-14 13:06:00Z')),0,'quiet reminders never catch up');
update public.notification_preferences set quiet_hours_start=null,quiet_hours_end=null,daily_summary=true,overdue_digest=true where user_id=auth.uid();
select is((select category from private.due_reminders('2027-03-14 12:00:00Z')),'summary','daily summary with work');
select is((select category from private.due_reminders('2027-03-15 21:00:00Z')),'overdue','one overdue digest');
update public.calendar_events set deleted_at=now() where user_id=auth.uid();
select is((select count(*)::int from private.due_reminders('2027-03-14 13:00:00Z')),0,'deleted events suppressed');
select * from finish();
rollback;
