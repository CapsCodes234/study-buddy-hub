begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(82);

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
insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,node_type,title)
values ('20000000-0000-4000-9000-000000000090','00000000-0000-4000-9000-000000000002','10000000-0000-4000-9000-000000000002','learning_outcome','Other');

create function public.t_days(n int default 1) returns bigint language sql security definer as $$
  select count(*) from public.activity_events where user_id=('00000000-0000-4000-9000-00000000000'||n)::uuid $$;
-- Forgets the recorded days and pretends there were some: t_past(3,1) is three days that end yesterday.
create function public.t_past(length int default 0, ago int default 1) returns void language sql security definer as $$
  delete from public.activity_events;
  insert into public.activity_events(user_id,event_type,study_date) select '00000000-0000-4000-9000-000000000001','study_day',
    private.study_date('UTC')-ago-i from generate_series(0,length-1) i $$;
create function public.t_codes() returns text language sql security definer as $$
  select coalesce(string_agg(milestone_code,' ' order by milestone_code),'') from public.user_milestones
  where user_id='00000000-0000-4000-9000-000000000001' and milestone_code<>'start' $$;
-- Saves a rating from the version that is stored now, as the app does.
create function public.t_rate(node text, status text, op uuid default gen_random_uuid()) returns text language sql as $$
  select confidence_status from public.set_syllabus_progress('10000000-0000-4000-9000-000000000001',null,
    ('20000000-0000-4000-9000-0000000000'||node)::uuid,status,
    (select version from public.user_syllabus_progress where custom_syllabus_node_id=('20000000-0000-4000-9000-0000000000'||node)::uuid),op) $$;
create function public.t_finish(done boolean) returns void language sql as $$
  select public.set_planner_completion(id,version,done) from public.calendar_events where title='Task' $$;
create function public.t_paper(op uuid) returns void language sql as $$
  insert into public.paper_attempts(user_id,user_subject_id,client_operation_id,component_name_snapshot,score,max_marks)
  values (auth.uid(),'10000000-0000-4000-9000-000000000001',op,'Paper 1',0,75) $$;

-- Permissions
select ok(not has_table_privilege('authenticated','public.activity_events','insert,update,delete'),'students cannot write study days');
select ok(not has_table_privilege('authenticated','public.user_milestones','insert,update,delete'),'students cannot write achievements');
select ok(not has_function_privilege('anon','public.study_summary(text)','execute')
  and not has_function_privilege('anon','public.take_milestones()','execute'),'guests cannot call either function');
select ok(has_function_privilege('authenticated','public.study_summary(text)','execute')
  and has_function_privilege('authenticated','public.take_milestones()','execute'),'students can call both');
select ok(not has_function_privilege('authenticated','private.study_date(text,timestamptz)','execute')
  and not has_function_privilege('authenticated','private.record_study_day()','execute'),'the rest stays internal');
select is((select count(*)::int from pg_proc where pronamespace='private'::regnamespace
  and proname in ('study_date','record_study_day','study_summary','take_milestones') and proconfig @> array['search_path=""']),4,'every function has an empty search path');

-- Local dates
select is(private.study_date('America/New_York','2027-01-01 04:59:59+00'),'2026-12-31'::date,'one second before midnight, and the year');
select is(private.study_date('America/New_York','2027-01-01 05:00:00+00'),'2027-01-01'::date,'midnight');
select is(private.study_date('Europe/London','2027-03-27 23:30+00'),'2027-03-27'::date,'before the clocks go forward');
select is(private.study_date('Europe/London','2027-03-28 23:30+00'),'2027-03-29'::date,'and after');
select is(private.study_date('Europe/London','2027-10-30 23:30+00'),'2027-10-31'::date,'before the clocks go back');
select is(private.study_date('Europe/London','2027-10-31 23:30+00'),'2027-10-31'::date,'and after, a day of 25 hours');
select is(private.study_date('Africa/Accra','2028-02-29 12:00+00'),'2028-02-29'::date,'a leap day');
select is(private.study_date('Pacific/Kiritimati','2026-12-28 10:00+00'),'2026-12-29'::date,'14 hours ahead');
select is(private.study_date('Etc/GMT+12','2026-12-28 11:59+00'),'2026-12-27'::date,'12 hours behind');
select is(private.study_date('Nowhere/Land','2026-12-28 23:59+00'),'2026-12-28'::date,'an unknown zone falls back to UTC');
select is(private.study_date('XXX-100','2026-12-28 12:00+00'),'2026-12-28'::date,'an invented offset cannot move the date');
select is(private.study_date('XXX100','2026-12-28 12:00+00'),'2026-12-28'::date,'in either direction');
select is(private.study_date(null,'2026-12-28 12:00+00'),'2026-12-28'::date,'nor can a missing one');

select set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000001',true);
set local role authenticated;
select throws_ok($$insert into public.activity_events(user_id,event_type,study_date) values (auth.uid(),'study_day',current_date)$$,'42501',null,'a student cannot add a day');
select throws_ok($$insert into public.user_milestones(user_id,milestone_code) values (auth.uid(),'streak:100')$$,'42501',null,'or an achievement');
select is(public.study_summary('UTC') - 'today','{"current":0,"best":0,"total":0,"days":[],"started":false,"waiting":false,"milestones":[]}'::jsonb,'a new student starts empty');
select is(public.take_milestones(),'{"fresh":[]}'::jsonb,'and has nothing to celebrate');

-- What counts
select is(public.t_rate('12','red','40000000-0000-4000-9000-000000000001'),'red','a first rating is saved');
select is(public.t_days(),1::bigint,'and counts');
select is((select entity_type||' '||(study_date=(now() at time zone 'UTC')::date)||' '||(occurred_at=now()) from public.activity_events),'rating true true','with the date and time of the server');
select public.t_rate('12','amber');
select public.t_paper(gen_random_uuid());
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

create function public.t_fail() returns trigger language plpgsql as $$ begin raise exception 'broken'; end $$;
create trigger t_fail before insert on public.activity_events for each row execute function public.t_fail();
set local role authenticated;
set local client_min_messages = error;
select is(public.t_rate('30','green'),'green','a problem while recording never blocks the rating');
reset role;
drop trigger t_fail on public.activity_events;
set local role authenticated;

-- Streaks
create temp view streak as select s->>'current' as current, s->>'best' as best, s->>'total' as total, jsonb_array_length(s->'days') as recent
  from (select public.study_summary('UTC') s) x;
select public.t_past(3,1);
select is((select streak::text from streak),'(3,3,3,3)','a streak lives on through the next day');
select public.t_past(3,2);
select is((select streak::text from streak),'(0,3,3,3)','and ends when that day has passed, with best and total kept');
select public.t_rate('30','red');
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

-- The time zone of the device
select is(public.study_summary('Asia/Calcutta')->>'today',(now() at time zone 'Asia/Calcutta')::date::text,'the date of the device’s zone');
select is((select timezone from public.user_preferences),'Asia/Calcutta','the zone is kept for the next save');
select public.study_summary('XXX-100');
select public.study_summary(null);
select is((select timezone from public.user_preferences),'Asia/Calcutta','an invalid or missing zone changes nothing');
select is((select reminder_timezone from public.notification_preferences),'UTC','reminders keep their own zone');
select public.study_summary('UTC');

-- Milestones of the streak
select is(public.t_codes(),'','no streak achievement so far');
select public.t_past(10,2); select public.t_rate('30','amber');
select is(public.t_codes(),'','ten days, a missed one and today are not a week in a row');
select public.t_past(5,1); select public.t_rate('30','red');
select is(public.t_codes(),'','six days are not enough');
select public.t_past(6,1); select public.t_rate('30','green');
select is(public.t_codes(),'streak:7','seven days');
select public.t_past(12,1); select public.t_rate('30','red');
select is(public.t_codes(),'streak:7','13 days, with seven reached again, add nothing');
select public.t_past(13,1); select public.t_rate('30','green');
select is(public.t_codes(),'streak:14 streak:7','14 days');
select public.t_past(29,1); select public.t_rate('30','red');
select public.t_past(59,1); select public.t_rate('30','green');
select is(public.t_codes(),'streak:14 streak:30 streak:60 streak:7','30 and 60 days');
select public.t_past(98,1); select public.t_rate('30','red');
select is(public.t_codes(),'streak:14 streak:30 streak:60 streak:7','99 days');
select public.t_past(99,1); select public.t_rate('30','amber');
select is(public.t_codes(),'streak:100 streak:14 streak:30 streak:60 streak:7','100 days');

-- Taking achievements for display. Outcome 12 is confident and two papers are marked, so 1 outcome and 1 paper are due.
select is(public.study_summary('UTC')->'waiting','true'::jsonb,'streak achievements wait to be shown');
select is(public.take_milestones()->'fresh','["outcomes:1","papers:1","streak:100","streak:14","streak:30","streak:60","streak:7"]'::jsonb,'one call takes everything new');
select is(public.take_milestones()->'fresh','[]'::jsonb,'a second device gets nothing');
select is(public.study_summary('UTC')->'waiting','false'::jsonb,'and nothing waits');
select public.t_rate('13','green');
select is(public.take_milestones()->'fresh','["chapter:20000000-0000-4000-9000-000000000010"]'::jsonb,'a chapter needs every outcome, also those in a subtopic');
select public.t_rate('13','red'); select public.t_rate('13','green');
select is(public.take_milestones()->'fresh','[]'::jsonb,'losing it and reaching it again is not new');
select public.t_rate('21','green'); select public.t_rate('30','green');
select is(public.take_milestones()->'fresh','["chapter:20000000-0000-4000-9000-000000000020","subject:10000000-0000-4000-9000-000000000001"]'::jsonb,'the whole subject, and no chapter for an outcome that has none');

-- An earlier day, and an existing student
reset role;
delete from public.user_milestones;
insert into public.user_milestones(user_id,milestone_code,achieved_at,acknowledged_at) values
  ('00000000-0000-4000-9000-000000000001','streak:7',now()-interval '3 days',null),
  ('00000000-0000-4000-9000-000000000001','start',now(),now());
delete from public.user_syllabus_progress; delete from public.paper_attempts;
set local role authenticated;
select is(public.take_milestones()->'fresh','[]'::jsonb,'a streak achievement from an earlier day is not announced late');
select is(public.study_summary('UTC')->'waiting','false'::jsonb,'but counts as taken');
reset role;
delete from public.user_milestones;
insert into public.user_milestones(user_id,milestone_code) values ('00000000-0000-4000-9000-000000000001','streak:7');
set local role authenticated;
select public.t_rate('12','green');
select is(public.take_milestones()->'fresh','[]'::jsonb,'the first call reports no history as news');
select is(public.t_codes(),'outcomes:1 streak:7','but records it');
reset role;
update public.user_subjects set is_archived=true where id='10000000-0000-4000-9000-000000000001';
delete from public.user_milestones where milestone_code='outcomes:1';
set local role authenticated;
select is(public.take_milestones()->'fresh','[]'::jsonb,'archived subjects do not count');

-- Other accounts
select set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000002',true);
select is((select count(*)::int from public.activity_events)+(select count(*)::int from public.user_milestones),0,'another student sees none of this');
select is(public.study_summary('UTC')->'total','0'::jsonb,'nor in the summary');
select throws_ok($$select public.t_rate('12','red')$$,null,null,'and cannot rate for the first student');
select is(public.t_days(2),0::bigint,'so no day is recorded for them');
select set_config('request.jwt.claim.sub','',true);
select throws_ok($$select public.study_summary('UTC')$$,'42501',null,'no account, no summary');
select throws_ok($$select public.take_milestones()$$,'42501',null,'and no achievements');
select * from finish();
rollback;
