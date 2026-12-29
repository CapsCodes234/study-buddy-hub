begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(146);
-- Study days and achievements are recorded at the end of a transaction. This file is a single one that is undone, so here the end of each
-- statement has to do. supabase/tests/achievement-order.mjs shows the same with real transactions.
set constraints all immediate;

-- Two students. The first has a chapter with a subtopic, a second chapter and an outcome without a chapter.
insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select ('00000000-0000-4000-9000-00000000000'||n)::uuid, 'streak'||n||'@example.test',
  'authenticated','authenticated','{"provider":"email","providers":["email"]}','{}',now(),now() from generate_series(1,2) n;
insert into public.user_subjects(id,user_id,catalogue_subject_id)
select ('10000000-0000-4000-9000-00000000000'||n)::uuid, ('00000000-0000-4000-9000-00000000000'||n)::uuid,
  (select id from public.catalogue_subjects where code='9709' limit 1) from generate_series(1,2) n;
insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,parent_id,node_type,title)
select ('20000000-0000-4000-9000-0000000000'||n)::uuid, '00000000-0000-4000-9000-000000000001', '10000000-0000-4000-9000-000000000001',
  ('20000000-0000-4000-9000-0000000000'||p)::uuid, t, 'Made up '||n
from (values ('10',null,'topic'),('11','10','subtopic'),('12','11','learning_outcome'),('13','10','learning_outcome'),
  ('20',null,'topic'),('21','20','learning_outcome'),('30',null,'learning_outcome')) v(n,p,t);

-- The second student has records of every kind from start to finish: 45 days in a row up to today, 12 confident outcomes
-- in a complete chapter, 6 papers and the achievements of all that. Whatever forgets whose records it reads shows it.
insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,parent_id,node_type,title)
select ('20000000-0000-4000-9000-0000000001'||lpad(n::text,2,'0'))::uuid,'00000000-0000-4000-9000-000000000002','10000000-0000-4000-9000-000000000002',
  case when n>0 then '20000000-0000-4000-9000-000000000100'::uuid end, case when n>0 then 'learning_outcome' else 'topic' end,'Other '||n from generate_series(0,12) n;
insert into public.user_syllabus_progress(user_id,user_subject_id,custom_syllabus_node_id,confidence_status,last_reviewed_at)
select user_id,user_subject_id,id,'green',now()-interval '1 hour' from public.custom_syllabus_nodes where title like 'Other %' and node_type='learning_outcome';
insert into public.paper_attempts(user_id,user_subject_id,client_operation_id,component_name_snapshot,score,max_marks,created_at)
select '00000000-0000-4000-9000-000000000002','10000000-0000-4000-9000-000000000002',gen_random_uuid(),'Other paper',50,75,now()-n*interval '1 day' from generate_series(1,6) n;
insert into public.activity_events(user_id,event_type,study_date,occurred_at)
select '00000000-0000-4000-9000-000000000002','study_day',(now() at time zone 'UTC')::date-n,now()-n*interval '1 day' from generate_series(0,44) n;
select set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000002',true);
create temp table other_before as select public.study_summary() as summary;

-- All helpers leave the second student alone.
create function public.t_days(n int default 1) returns bigint language sql security definer as $$
  select count(*) from public.activity_events where user_id=('00000000-0000-4000-9000-00000000000'||n)::uuid $$;
create function public.t_other() returns text language sql security definer as $$
  select md5(string_agg(row,'' order by row)) from (
    select e::text from public.activity_events e where user_id='00000000-0000-4000-9000-000000000002'
    union all select m::text from public.user_milestones m where user_id='00000000-0000-4000-9000-000000000002'
    union all select p::text from public.user_syllabus_progress p where user_id='00000000-0000-4000-9000-000000000002'
    union all select a::text from public.paper_attempts a where user_id='00000000-0000-4000-9000-000000000002') r(row) $$;
create temp table other_rows as select public.t_other() as mark;
grant select on other_before, other_rows to authenticated;
-- Forgets the recorded days and pretends there were some: t_past(3,1) is three days that end yesterday.
create function public.t_past(length int default 0, ago int default 1) returns void language sql security definer as $$
  delete from public.activity_events where user_id='00000000-0000-4000-9000-000000000001';
  insert into public.activity_events(user_id,event_type,study_date,occurred_at) select '00000000-0000-4000-9000-000000000001','study_day',
    (now() at time zone 'UTC')::date-ago-i,now()-(ago+i)*interval '1 day' from generate_series(0,length-1) i $$;
create function public.t_forget(milestones boolean default true, work boolean default false) returns void language sql security definer as $$
  delete from public.user_milestones where user_id='00000000-0000-4000-9000-000000000001' and milestones;
  delete from public.user_syllabus_progress where user_id='00000000-0000-4000-9000-000000000001' and work;
  delete from public.paper_attempts where user_id='00000000-0000-4000-9000-000000000001' and work;
  delete from public.activity_events where user_id='00000000-0000-4000-9000-000000000001' and work $$;
create function public.t_codes() returns text language sql security definer as $$
  select coalesce(string_agg(milestone_code,' ' order by milestone_code),'') from public.user_milestones
  where user_id='00000000-0000-4000-9000-000000000001' $$;
-- Saves a rating from the version that is stored now, as the app does.
create function public.t_rate(node text, status text, op uuid default gen_random_uuid()) returns text language sql as $$
  select confidence_status from public.set_syllabus_progress('10000000-0000-4000-9000-000000000001',null,
    ('20000000-0000-4000-9000-0000000000'||node)::uuid,status,
    (select version from public.user_syllabus_progress where custom_syllabus_node_id=('20000000-0000-4000-9000-0000000000'||node)::uuid),op) $$;
create function public.t_finish(done boolean) returns void language sql as $$
  select public.set_planner_completion(id,version,done) from public.calendar_events where title='Task' $$;
create function public.t_paper(op uuid default gen_random_uuid()) returns void language sql as $$
  insert into public.paper_attempts(user_id,user_subject_id,client_operation_id,component_name_snapshot,score,max_marks)
  values (auth.uid(),'10000000-0000-4000-9000-000000000001',op,'Paper 1',0,75) $$;
create function public.t_admin(command text) returns void language plpgsql security definer as $$ begin execute command; end $$;

-- One test is one transaction, so every save in it has the same time. This lets a minute pass for what is stored.
-- It works without a student, as maintenance does. Otherwise it would record achievements while it moves their times.
create function public.t_later() returns void language sql security definer as $$
  select set_config('t.student',current_setting('request.jwt.claim.sub',true),true), set_config('request.jwt.claim.sub','',true);
  update public.activity_events set occurred_at=occurred_at-interval '1 minute' where user_id='00000000-0000-4000-9000-000000000001';
  update public.user_milestones set achieved_at=achieved_at-interval '1 minute' where user_id='00000000-0000-4000-9000-000000000001';
  update public.user_syllabus_progress set last_reviewed_at=last_reviewed_at-interval '1 minute' where user_id='00000000-0000-4000-9000-000000000001';
  update public.paper_attempts set created_at=created_at-interval '1 minute' where user_id='00000000-0000-4000-9000-000000000001';
  select set_config('request.jwt.claim.sub',current_setting('t.student'),true) $$;
-- What the app would celebrate for the save that was just made: the achievements that carry its time.
create function public.t_new() returns text language sql as $$
  select coalesce(string_agg(key,' ' order by key),'') from jsonb_each_text(public.study_summary()->'milestones') where value::timestamptz=now() $$;
-- The zone that the app sends with a request.
create function public.t_zone(zone text) returns void language sql as $$
  select set_config('request.headers',json_build_object('x-time-zone',zone)::text,true) $$;
create function public.t_date(zone text, at timestamptz) returns date language plpgsql as $$
  begin perform public.t_zone(zone); return private.study_date(at); end $$;
create function public.t_headers(headers text) returns date language plpgsql as $$
  begin perform set_config('request.headers',headers,true); return private.study_date('2026-12-28 12:00+00'); end $$;

-- Permissions
select ok(not has_table_privilege('authenticated','public.activity_events','insert,update,delete'),'students cannot write study days');
select ok(not has_table_privilege('authenticated','public.user_milestones','insert,update,delete'),'students cannot write achievements');
select ok(not has_function_privilege('anon','public.study_summary()','execute')
  and not has_function_privilege('anon','private.study_summary()','execute'),'guests cannot ask for a summary');
select ok(has_function_privilege('authenticated','public.study_summary()','execute'),'students can');
select ok(not has_function_privilege('authenticated','private.study_date(timestamptz)','execute')
  and not has_function_privilege('authenticated','private.record_study_day()','execute')
  and not has_function_privilege('authenticated','private.record_milestones()','execute')
  and not has_function_privilege('authenticated','private.stamp_paper()','execute')
  and not has_function_privilege('authenticated','private.reached_milestones(uuid)','execute')
  and not has_function_privilege('authenticated','private.reached_streaks(uuid)','execute')
  and not has_function_privilege('authenticated','private.take_turn(uuid)','execute'),'the rest stays internal');
select is((select count(*)::int from pg_proc where pronamespace in ('private'::regnamespace,'public'::regnamespace)
  and proname in ('study_date','record_study_day','reached_milestones','record_milestones','stamp_paper','study_summary','reached_streaks','take_turn') and proconfig @> array['search_path=""']),9,'every function has an empty search path');
select is((select string_agg(oid::regprocedure::text,' ') from pg_proc where pronamespace='public'::regnamespace and proname ~ 'study_summary|milestones'),
  'study_summary()','the app has one function, and it takes nothing that could be wrong');
select is((select string_agg(tgrelid::regclass||' '||tgname,', ' order by tgrelid::regclass::text,tgname) from pg_trigger
  where tgfoid='private.record_milestones()'::regprocedure and tgdeferrable and tginitdeferred and tgenabled='O'),
  'custom_syllabus_nodes nodes_milestones_changed, custom_syllabus_nodes nodes_milestones_new, paper_attempts attempts_milestones, '||
  'user_subjects subjects_milestones, user_syllabus_progress progress_milestones_changed, user_syllabus_progress progress_milestones_new',
  'everything that can change an achievement waits for the end of its transaction to record it');
select is((select count(*)::int from pg_trigger where tgfoid='private.record_milestones()'::regprocedure),6,'and nothing else records any');
select is((select string_agg(tgrelid::regclass||' '||tgname,', ' order by tgrelid::regclass::text,tgname) from pg_trigger
  where tgfoid='private.record_study_day()'::regprocedure and tgdeferrable and tginitdeferred and tgenabled='O'),
  'calendar_events events_day, paper_attempts attempts_day, user_syllabus_progress progress_day_changed, user_syllabus_progress progress_day_new',
  'whether a save is a study day is decided at the end of its transaction too');
select is((select count(*)::int from pg_trigger where tgfoid='private.record_study_day()'::regprocedure),4,'and nowhere else');

-- Local dates
select is(public.t_date('America/New_York','2027-01-01 04:59:59+00'),'2026-12-31'::date,'one second before midnight, and the year');
select is(public.t_date('America/New_York','2027-01-01 05:00:00+00'),'2027-01-01'::date,'midnight');
select is(public.t_date('Europe/London','2027-03-27 23:30+00'),'2027-03-27'::date,'before the clocks go forward');
select is(public.t_date('Europe/London','2027-03-28 23:30+00'),'2027-03-29'::date,'and after');
select is(public.t_date('Europe/London','2027-10-30 23:30+00'),'2027-10-31'::date,'before the clocks go back');
select is(public.t_date('Europe/London','2027-10-31 23:30+00'),'2027-10-31'::date,'and after, a day of 25 hours');
select is(public.t_date('Africa/Accra','2028-02-29 12:00+00'),'2028-02-29'::date,'a leap day');
select is(public.t_date('Asia/Calcutta','2026-12-28 18:30+00'),'2026-12-29'::date,'an older name of a zone');
select is(public.t_date('Pacific/Kiritimati','2026-12-28 10:00+00'),'2026-12-29'::date,'14 hours ahead');
select is(public.t_date('Etc/GMT+12','2026-12-28 11:59+00'),'2026-12-27'::date,'12 hours behind');
select is(public.t_date('Nowhere/Land','2026-12-28 23:59+00'),'2026-12-28'::date,'an unknown zone falls back to UTC');
select is(public.t_date('XXX-100','2026-12-28 12:00+00'),'2026-12-28'::date,'an invented offset cannot move the date');
select is(public.t_date('XXX100','2026-12-28 12:00+00'),'2026-12-28'::date,'in either direction');
select is(public.t_date(null,'2026-12-28 12:00+00'),'2026-12-28'::date,'nor can a missing one');
select is(public.t_date('','2026-12-28 12:00+00'),'2026-12-28'::date,'an empty one');
select is(public.t_date(repeat('Europe/',20000),'2026-12-28 12:00+00'),'2026-12-28'::date,'a very long one');
select is(public.t_headers(headers),'2026-12-28'::date,'or headers that are '||what)
from (values ('','empty'),('nonsense','not readable'),('[1]','a list'),('5','a number'),('null','null'),('{}','without a zone')) h(headers,what);
select public.t_zone('UTC');

select set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000001',true);
set local role authenticated;
select throws_ok($$insert into public.activity_events(user_id,event_type,study_date) values (auth.uid(),'study_day',current_date)$$,'42501',null,'a student cannot add a day');
select throws_ok($$insert into public.user_milestones(user_id,milestone_code) values (auth.uid(),'streak:100')$$,'42501',null,'or an achievement');
select is(public.study_summary() - 'today','{"current":0,"best":0,"total":0,"days":[],"milestones":{}}'::jsonb,'a new student starts empty, beside one with many records');

-- What counts
select is(public.t_rate('12','red','40000000-0000-4000-9000-000000000001'),'red','a first rating is saved');
select is(public.t_days(),1::bigint,'and counts');
select is((select entity_type||' '||(study_date=(now() at time zone 'UTC')::date)||' '||(occurred_at=now())||' '||(entity_id=(select id from public.user_syllabus_progress))
  from public.activity_events),'rating true true true','with the date and time of the server');
select public.t_rate('12','amber');
select public.t_paper();
select is(public.t_days(),1::bigint,'more work on the same day is one day');
select public.t_past();
select public.t_rate('12','amber');
select is(public.t_days(),0::bigint,'saving the same rating again does not count');
select public.t_rate('12',null);
select is(public.t_days(),0::bigint,'removing a rating does not count');
select throws_ok($$select public.set_syllabus_progress('10000000-0000-4000-9000-000000000001',null,'20000000-0000-4000-9000-000000000012','red',99)$$,'40001',null,'an outdated save is rejected');
select is(public.t_days(),0::bigint,'and does not count');
select public.t_rate('12','green');
select is(public.t_days(),1::bigint,'a changed rating counts');
select public.t_past();
select public.t_rate('13','red','40000000-0000-4000-9000-000000000001');
select is(public.t_days(),0::bigint,'a repeated operation does not count again');
select public.t_rate('21',null);
select is(public.t_days(),0::bigint,'an empty rating does not count');

select lives_ok($$insert into public.calendar_events(id,user_id,event_type,title,start_at,source_entity_type)
  values ('30000000-0000-4000-9000-000000000001',auth.uid(),'other','Task',now(),'task'),
  ('30000000-0000-4000-9000-000000000002',auth.uid(),'study','Planned paper',now(),'paper_plan')$$,'a task and a planned paper are created');
select is(public.t_days(),0::bigint,'neither counts');
select public.t_finish(true);
select is((select string_agg(entity_type,',') from public.activity_events),'task','a finished task counts');
select public.t_past();
select public.t_finish(true);
select public.t_finish(false);
select is(public.t_days(),0::bigint,'finishing it twice or reopening it does not count');
select public.t_paper('50000000-0000-4000-9000-000000000001');
select is((select string_agg(entity_type,',') from public.activity_events),'paper','a marked paper counts, with zero marks too');
select public.t_past();
select throws_ok($$select public.t_paper('50000000-0000-4000-9000-000000000001')$$,'23505',null,'the same paper cannot be saved twice');
select is(public.t_days(),0::bigint,'and the retry does not count');
select public.t_paper('50000000-0000-8000-9000-000000000002');
select public.t_rate('30','red','40000000-0000-8000-9000-000000000003');
select is(public.t_days(),0::bigint,'imported papers and ratings do not count');
reset role;
select set_config('request.jwt.claim.sub','',true);
update public.user_syllabus_progress set confidence_status='amber' where custom_syllabus_node_id='20000000-0000-4000-9000-000000000030';
select is(public.t_days(),0::bigint,'work done without the student does not count');
select set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000001',true);

-- A problem with motivation never costs the student work
create function public.t_fail() returns trigger language plpgsql as $$ begin raise exception 'broken'; end $$;
create trigger t_fail before insert on public.activity_events for each row execute function public.t_fail();
set local role authenticated;
set local client_min_messages = error;
select is(public.t_rate('30','green'),'green','a problem while recording the day never blocks a rating');
select lives_ok($$select public.t_paper('50000000-0000-4000-9000-000000000009')$$,'or a paper');
select public.t_finish(true);
select is((select completed_at from public.calendar_events where title='Task'),now(),'or a finished task');
select is(public.t_days(),0::bigint,'only the day is missing');
select public.t_admin('drop trigger t_fail on public.activity_events');
select public.t_rate('30','red');
select is(public.t_days(),1::bigint,'and the next save on that day adds it');

-- Streaks
create temp view streak as select s->>'current' as current, s->>'best' as best, s->>'total' as total, jsonb_array_length(s->'days') as recent
  from (select public.study_summary() s) x;
select public.t_past(3,1);
select is((select streak::text from streak),'(3,3,3,3)','a streak lives on through the next day');
select public.t_past(3,2);
select is((select streak::text from streak),'(0,3,3,3)','and ends when that day has passed, with best and total kept');
select public.t_rate('30','amber');
select is((select streak::text from streak),'(1,3,4,4)','studying starts a new one');
select public.t_past(3,1);
select public.t_rate('30','green');
select is((select streak::text from streak),'(4,4,4,4)','studying today extends it');
select public.t_past(400,0);
select is((select streak::text from streak),'(400,400,400,30)','a long history sends 30 days, across months and a year');
select public.t_past(1,29);
select is((select recent from streak),1,'29 days ago is within the last 30 days');
select public.t_past(1,30);
select is((select recent from streak),0,'30 days ago is not');
select public.t_past(3,1);
select public.t_admin($q$insert into public.activity_events(user_id,event_type,study_date,occurred_at) select user_id,event_type,study_date,occurred_at+interval '1 second'
  from public.activity_events where user_id='00000000-0000-4000-9000-000000000001'$q$);
select is((select streak::text from streak),'(3,3,3,3)','a day that two saves stored at the same moment counts once');

-- Every save is dated by the zone it was sent from. Nobody has to ask for a summary in between.
select public.t_past();
select public.t_zone('Pacific/Honolulu'); select public.study_summary();
select public.t_zone('Pacific/Kiritimati'); select public.study_summary();
select public.t_zone('Pacific/Honolulu'); select public.t_rate('30','red');
select is((select string_agg(study_date::text,' ') from public.activity_events),(now() at time zone 'Pacific/Honolulu')::date::text,'back in the first zone, its date is used');
select public.t_zone('Pacific/Kiritimati'); select public.t_rate('30','amber');
select is((select string_agg(study_date::text,' ' order by study_date) from public.activity_events),
  (now() at time zone 'Pacific/Honolulu')::date||' '||(now() at time zone 'Pacific/Kiritimati')::date,'and a device elsewhere uses its own');
select is(public.study_summary()->>'today',(now() at time zone 'Pacific/Kiritimati')::date::text,'the summary too');
select public.t_zone('Nowhere/Land');
select is(public.study_summary()->>'today',(now() at time zone 'UTC')::date::text,'an unknown zone gives the date in UTC');
select is((select timezone from public.user_preferences),'UTC','no zone is remembered');
select is((select reminder_timezone from public.notification_preferences),'UTC','and reminders keep their own');
select public.t_zone('UTC');

-- Streak achievements
select public.t_past(); select public.t_forget();
select public.t_past(6,2); select public.t_rate('30','red');
select ok(not public.study_summary()->'milestones' ?| array['streak:7'],'six days, a missed one and today are not a week in a row');
select public.t_past(5,1); select public.t_rate('30','amber');
select ok(not public.study_summary()->'milestones' ?| array['streak:7'],'six days are not enough');
select public.t_past(6,1); select public.t_rate('30','red');
select ok(public.t_codes() like '%streak:7%','the save itself records the achievement');
select ok(public.t_new() like '%streak:7','seven days are reached by this save');
select public.t_later(); select public.t_past(12,1); select public.t_rate('30','amber');
select is(public.t_new(),'','13 days, with seven reached again, are no news');
select public.t_past(13,1); select public.t_rate('30','red');
select is(public.t_new(),'streak:14','14 days');
select public.t_later(); select public.t_past(29,1); select public.t_rate('30','amber');
select is(public.t_new(),'streak:30','30 days');
select public.t_later(); select public.t_past(59,1); select public.t_rate('30','red');
select is(public.t_new(),'streak:60','60 days');
select public.t_later(); select public.t_past(98,1); select public.t_rate('30','amber');
select is(public.t_new(),'','99 days');
select public.t_past(99,1); select public.t_rate('30','red');
select is(public.t_new(),'streak:100','100 days');

-- Recorded at the end of the transaction, not before. What is taken back within it was never reached.
select public.t_past(); select public.t_forget(true,true);
set constraints all deferred;
select public.t_rate('12','green'); select public.t_rate('12','red'); select public.t_rate('30','green');
select is(public.t_codes()||public.t_days(),'0','nothing is recorded while the transaction goes on');
set constraints all immediate;
select is(public.t_codes()||' '||public.t_days(),'outcomes:1 1','it is at the end, and its three ratings make one day');
select public.t_forget(true,true);
set constraints all deferred;
select public.t_rate('12','green'); select public.t_rate('12','red');
set constraints all immediate;
select is(public.t_codes(),'','what the same transaction took back is not');
select public.t_past(); select public.t_forget(true,true);
set constraints all deferred;
select public.t_rate('12','green'); select public.t_paper();
select public.t_admin($q$update public.user_subjects set is_archived=true where user_id='00000000-0000-4000-9000-000000000001'$q$);
set constraints all immediate;
select is(public.t_codes()||public.t_days(),'0','nor is work in a subject that the same transaction archives');
select public.t_admin($q$update public.user_subjects set is_archived=false where user_id='00000000-0000-4000-9000-000000000001'$q$);
select is(public.t_days(),0::bigint,'restoring it brings no study day');

-- A change of the syllabus has a time of its own, so that no study save gets the credit
select public.t_forget(true,true); select public.t_rate('13','green'); select public.t_later();
select public.t_admin($q$update public.custom_syllabus_nodes set deleted_at=now() where id='20000000-0000-4000-9000-000000000012'$q$);
select is(public.t_codes(),'chapter:20000000-0000-4000-9000-000000000010 outcomes:1','deleting the last open outcome completes the chapter');
select is((select string_agg(milestone_code,' ') from public.user_milestones where achieved_at=now()),'chapter:20000000-0000-4000-9000-000000000010','at the time of the deletion');
select public.t_admin($q$update public.custom_syllabus_nodes set deleted_at=null where id='20000000-0000-4000-9000-000000000012'$q$);
select public.t_forget(true,true); select public.t_rate('30','red');

-- A streak that was reached earlier but only recorded now
select public.t_forget(); select public.t_past(8,40); select public.t_rate('30','amber');
select is(public.t_new(),'','a streak that ended long ago is not news today');
select is((select achieved_at::date from public.user_milestones where milestone_code='streak:7'),(now()-interval '41 days')::date,'it is recorded with the day it was reached');
select is(public.study_summary()->>'current','1','and today is a new streak');

-- The save that earned an achievement stays the same, whoever asks and however often
select public.t_forget(true,true);
select public.t_rate('12','green'); select public.t_later(); select public.t_rate('13','green');
select is(public.t_new(),'chapter:20000000-0000-4000-9000-000000000010','the second of two saves completed the chapter, not the first outcome');
select is((select achieved_at from public.user_milestones where milestone_code='outcomes:1'),now()-interval '1 minute','that belongs to the first save');
select is(public.study_summary(),public.study_summary(),'asking again gives the same answer');
select public.t_later(); select public.t_rate('13','red'); select public.t_rate('13','green');
select is(public.t_new(),'','losing it and reaching it again is not new');
select public.t_rate('21','green');
select is(public.t_new(),'chapter:20000000-0000-4000-9000-000000000020','a second chapter');
select public.t_later(); select public.t_rate('30','green');
select is(public.t_new(),'subject:10000000-0000-4000-9000-000000000001','the whole subject, and no chapter for an outcome that has none');
select public.t_later(); select public.t_paper();
select is(public.t_new(),'papers:1','a first paper');
select public.t_later(); select public.t_paper(); select public.t_later(); select public.t_paper(); select public.t_later(); select public.t_paper(); select public.t_later(); select public.t_paper();
select public.t_later(); select public.t_paper();
select is(public.t_new(),'','the sixth paper');
select is((select achieved_at from public.user_milestones where milestone_code='papers:5'),now()-interval '1 minute','the fifth was the one before');

-- Work before the first look at the achievements, and an existing student
select public.t_forget(true,true); select public.t_rate('12','green');
select is(public.t_new(),'outcomes:1','what a new student earns before the first look is news');
select public.t_forget(); select public.t_later(); select public.t_rate('13','green');
select is(public.t_new(),'chapter:20000000-0000-4000-9000-000000000010','for an existing student only what this save completed is news');
select is(public.t_codes(),'chapter:20000000-0000-4000-9000-000000000010 outcomes:1','and history is recorded without a word');
select public.t_admin($q$update public.user_syllabus_progress set last_reviewed_at=null, created_at=now()-interval '1 year' where user_id='00000000-0000-4000-9000-000000000001'$q$);
select public.t_forget();
select is(public.t_new(),'','ratings without a time of their own are history');
select is(public.t_codes(),'chapter:20000000-0000-4000-9000-000000000010 outcomes:1','and count');

-- The first look fails, the student works on, and later it works again
select public.t_forget(true,true); select public.t_rate('21','amber');
select public.t_admin($q$create function public.t_broken() returns trigger language plpgsql as 'begin raise exception ''broken''; end';
  create trigger t_broken before insert on public.user_milestones for each row execute function public.t_broken()$q$);
select public.t_past(6,1);
select is(public.t_rate('12','green'),'green','a problem with achievements never blocks the rating');
select throws_ok('select public.study_summary()','P0001',null,'the summary fails as a whole');
select is(public.t_days()::text||' '||public.t_codes(),'7 ','the day is kept, and nothing is half recorded');
select public.t_admin('drop trigger t_broken on public.user_milestones');
select is(public.t_new(),'outcomes:1 streak:7','the next summary makes up for everything, still as news of that save');
select is((select confidence_status from public.user_syllabus_progress where custom_syllabus_node_id='20000000-0000-4000-9000-000000000012'),'green','and the rating is still there');

-- Dates out of order: the days before yesterday's and tomorrow's date are there, then today's work joins them.
reset role;
create function public.t_gap(goal int) returns void language sql security definer as $$
  select public.t_forget();
  delete from public.activity_events where user_id='00000000-0000-4000-9000-000000000001';
  insert into public.activity_events(user_id,event_type,study_date,occurred_at) select '00000000-0000-4000-9000-000000000001','study_day',
    (now() at time zone 'UTC')::date-i,now()-(i+2)*interval '1 hour' from generate_series(-1,goal-2) i where i<>0 $$;
create temp table goals(goal int, before jsonb, after jsonb);
grant all on goals to authenticated;
set local role authenticated;
do $$ declare goal int; n int := 0; b jsonb; begin
  foreach goal in array array[7,14,30,60,100] loop
    n := n+1; perform public.t_gap(goal); b := public.study_summary();
    perform public.t_rate('30',case when n%2=0 then 'red' else 'amber' end);
    insert into goals values (goal, b, public.study_summary());
  end loop; end $$;
select ok(not before->'milestones'?('streak:'||goal) and (after->'milestones'->>('streak:'||goal))::timestamptz=now(),
  'a date that arrives last completes a streak of '||goal||' days, and is the one that did') from goals order by goal;
select is((select count(*)::int from goals where (after->>'current')::int=goal and (after->>'best')::int=goal),5,'and the summary shows the same length');

-- After travelling west, tomorrow's date can be there already
select public.t_past(4,1); select public.t_admin($q$insert into public.activity_events(user_id,event_type,study_date) values ('00000000-0000-4000-9000-000000000001','study_day',(now() at time zone 'UTC')::date+1)$q$);
select is((select streak::text from streak),'(4,4,5,5)','the streak that today can still extend is shown');
select public.t_rate('30','red');
select is((select streak::text from streak),'(6,6,6,6)','today joins both sides');
select ok(public.study_summary()->'days'?(public.study_summary()->>'today'),'and is among the days');
select public.t_past(1,-1);
select is((select streak::text from streak),'(1,1,1,1)','a later date alone is a streak of one');
select ok(not public.study_summary()->'days'?(public.study_summary()->>'today'),'and today is not done yet');

-- What no longer belongs to the student's work
select public.t_past();
select public.t_rate('10','red'); select public.t_rate('11','red');
select is(public.t_days(),0::bigint,'a chapter or subtopic is not an outcome');
-- The same for a syllabus from the shared catalogue
select public.t_admin($q$update public.user_subjects set syllabus_version_id=(select v.id from public.syllabus_versions v join public.syllabuses s on s.id=v.syllabus_id
    join public.catalogue_subjects c on c.id=s.catalogue_subject_id where c.code='9709' limit 1) where user_id='00000000-0000-4000-9000-000000000001';
  insert into public.syllabus_nodes(id,syllabus_version_id,node_type,title) select ('60000000-0000-4000-9000-00000000000'||n)::uuid,syllabus_version_id,t,'Shared'
    from public.user_subjects, (values (1,'topic'),(2,'learning_outcome')) v(n,t) where user_id='00000000-0000-4000-9000-000000000001'$q$);
select public.set_syllabus_progress('10000000-0000-4000-9000-000000000001','60000000-0000-4000-9000-000000000001',null,'red');
select is(public.t_days(),0::bigint,'nor is a chapter of the catalogue');
select public.set_syllabus_progress('10000000-0000-4000-9000-000000000001','60000000-0000-4000-9000-000000000002',null,'red');
select is(public.t_days(),1::bigint,'an outcome of the catalogue counts');
select public.t_past();
select public.t_admin($q$update public.custom_syllabus_nodes set deleted_at=now() where id='20000000-0000-4000-9000-000000000021'$q$);
select public.t_rate('21','red'); select public.t_rate('21','amber');
select is(public.t_days(),0::bigint,'a deleted outcome does not count');
insert into public.paper_attempts(user_id,user_subject_id,client_operation_id,component_name_snapshot,score,max_marks,deleted_at)
values (auth.uid(),'10000000-0000-4000-9000-000000000001',gen_random_uuid(),'Paper 1',1,75,now());
select is(public.t_days(),0::bigint,'nor does a deleted paper');
select public.t_admin($q$update public.user_syllabus_progress set deleted_at=now() where user_id='00000000-0000-4000-9000-000000000001'$q$);
select public.t_admin($q$update public.user_syllabus_progress set confidence_status='green' where user_id='00000000-0000-4000-9000-000000000001'$q$);
select public.t_admin($q$update public.user_syllabus_progress set confidence_status='amber' where user_id='00000000-0000-4000-9000-000000000001'$q$);
select is(public.t_days(),0::bigint,'nor does a deleted rating');
select public.t_admin($q$update public.user_syllabus_progress set deleted_at=null where user_id='00000000-0000-4000-9000-000000000001';
  update public.user_subjects set deleted_at=now(), is_archived=true where user_id='00000000-0000-4000-9000-000000000001'$q$);
select public.t_rate('30','green'); select public.t_paper();
select is(public.t_days(),0::bigint,'nor does work in a deleted subject');
select public.t_admin($q$update public.user_subjects set deleted_at=null where user_id='00000000-0000-4000-9000-000000000001'$q$);
select public.t_rate('30','red'); select public.t_paper();
select public.t_admin($q$update public.calendar_events set completed_at=null, user_subject_id='10000000-0000-4000-9000-000000000001' where user_id='00000000-0000-4000-9000-000000000001'$q$);
select public.t_finish(true);
select is(public.t_days(),0::bigint,'nor do a rating, paper or task in an archived subject');
select public.t_rate('30','green'); select public.t_forget();
select is(public.t_new()||public.t_codes(),'','archived subjects earn no achievements');
select public.t_admin($q$update public.user_subjects set is_archived=false where user_id='00000000-0000-4000-9000-000000000001'$q$);
select public.t_finish(false); select public.t_finish(true);
select is(public.t_days(),1::bigint,'the same task counts in an active subject');

-- Two accounts, both with records
select public.t_past(3,1); select public.t_forget(); select public.t_rate('30','amber'); select public.t_rate('30','green');
select is((select count(*)::text||' '||count(distinct user_id) from public.activity_events),'4 1','the first student reads four study days, all their own');
select is((select streak::text from streak),'(4,4,4,4)','and their own streak');
select is((select count(distinct user_id)::int from public.user_milestones),1,'and their own achievements');
select set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000002',true);
select is((select count(*)::text||' '||count(distinct user_id) from public.activity_events),'45 1','the second student reads 45, all their own');
select is(public.study_summary(),(select summary from other_before),'and the same summary as at the start');
select is((select array_agg(key order by key) from jsonb_object_keys((select summary->'milestones' from other_before)) key),
  array['chapter:20000000-0000-4000-9000-000000000100','outcomes:1','outcomes:10','papers:1','papers:5','streak:14','streak:30','streak:7',
    'subject:10000000-0000-4000-9000-000000000002'],'with what they have reached');
select is((select summary-'milestones'-'days'-'today' from other_before),'{"current":45,"best":45,"total":45}'::jsonb,'and their longer streak');
select throws_ok($$select public.t_rate('12','red')$$,null,null,'they cannot rate for the first student');
select is(public.t_days(2),45::bigint,'which adds no day either');
select is(public.t_other(),(select mark from other_rows),'nothing of theirs changed while the first student worked');
select set_config('request.jwt.claim.sub','',true);
select throws_ok('select public.study_summary()','42501',null,'no account, no summary');
select * from finish();
rollback;
