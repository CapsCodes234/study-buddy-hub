begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(122);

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

-- A device that asks for these achievements. Without codes it only looks on.
create function public.t_take(variadic codes text[] default '{}') returns jsonb language sql as $$ select public.take_milestones(codes,null)->'fresh' $$;
-- A device that asks for everything that waits.
create function public.t_all() returns jsonb language plpgsql as $$ begin
  perform public.t_take();
  return public.take_milestones(array(select jsonb_array_elements_text(public.study_summary('UTC')->'waiting')),null)->'fresh'; end $$;
create function public.t_admin(command text) returns void language plpgsql security definer as $$ begin execute command; end $$;

-- Permissions
select ok(not has_table_privilege('authenticated','public.activity_events','insert,update,delete'),'students cannot write study days');
select ok(not has_table_privilege('authenticated','public.user_milestones','insert,update,delete'),'students cannot write achievements');
select ok(not has_function_privilege('anon','public.study_summary(text)','execute')
  and not has_function_privilege('anon','public.take_milestones(text[],uuid)','execute'),'guests cannot call either function');
select ok(has_function_privilege('authenticated','public.study_summary(text)','execute')
  and has_function_privilege('authenticated','public.take_milestones(text[],uuid)','execute'),'students can call both');
select ok(not has_function_privilege('authenticated','private.study_date(text,timestamptz)','execute')
  and not has_function_privilege('authenticated','private.record_study_day()','execute')
  and not has_function_privilege('authenticated','private.begin_milestones()','execute')
  and not has_function_privilege('authenticated','private.lock_study(uuid)','execute')
  and not has_function_privilege('authenticated','private.reached_milestones(uuid)','execute')
  and not has_function_privilege('authenticated','private.start_milestones(uuid)','execute')
  and not has_function_privilege('authenticated','private.record_streaks(uuid)','execute'),'the rest stays internal');
select is((select count(*)::int from pg_proc where pronamespace='private'::regnamespace
  and proname in ('study_date','lock_study','reached_milestones','start_milestones','record_streaks','begin_milestones','record_study_day','study_summary','take_milestones')
  and proconfig @> array['search_path=""']),9,'every function has an empty search path');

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
select is(public.study_summary('UTC') - 'today','{"current":0,"best":0,"total":0,"days":[],"started":false,"waiting":[],"milestones":[]}'::jsonb,'a new student starts empty');
select is(public.take_milestones('{}',null),'{"fresh":[]}'::jsonb,'and has nothing to celebrate');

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
select public.t_past(6,2); select public.t_rate('30','amber');
select is(public.t_codes(),'','six days, a missed one and today are not a week in a row');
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
select is(public.study_summary('UTC')->'waiting','["streak:100","streak:14","streak:30","streak:60","streak:7"]'::jsonb,'streak achievements wait to be shown');
select is(public.t_all(),'["outcomes:1","papers:1","streak:100","streak:14","streak:30","streak:60","streak:7"]'::jsonb,'one device can take everything new');
select is(public.t_take('outcomes:1','papers:1','streak:7'),'[]'::jsonb,'a second device gets nothing, even if it asks');
select is(public.study_summary('UTC')->'waiting','[]'::jsonb,'and nothing waits');
select public.t_rate('13','green');
select is(public.t_all(),'["chapter:20000000-0000-4000-9000-000000000010"]'::jsonb,'a chapter needs every outcome, also those in a subtopic');
select public.t_rate('13','red'); select public.t_rate('13','green');
select is(public.t_all(),'[]'::jsonb,'losing it and reaching it again is not new');
select public.t_rate('21','green'); select public.t_rate('30','green');
select is(public.t_all(),'["chapter:20000000-0000-4000-9000-000000000020","subject:10000000-0000-4000-9000-000000000001"]'::jsonb,'the whole subject, and no chapter for an outcome that has none');

-- An earlier day
reset role;
delete from public.user_milestones;
insert into public.user_milestones(user_id,milestone_code,achieved_at,acknowledged_at) values
  ('00000000-0000-4000-9000-000000000001','streak:7',now()-interval '3 days',null),
  ('00000000-0000-4000-9000-000000000001','start',now(),now());
delete from public.user_syllabus_progress; delete from public.paper_attempts; delete from public.activity_events;
set local role authenticated;
select is(public.t_take('streak:7'),'[]'::jsonb,'a streak achievement from an earlier day is not announced late');
select is(public.study_summary('UTC')->'waiting','[]'::jsonb,'but counts as taken');

-- Work before the first look at the achievements, and an existing student
select public.t_admin('delete from public.user_milestones; delete from public.activity_events');
select public.t_rate('12','green');
select is(public.study_summary('UTC')->'started','true'::jsonb,'the first save starts the list');
select is(public.t_take('outcomes:1'),'["outcomes:1"]'::jsonb,'so what a new student earns before the first look is news');
select public.t_admin('delete from public.user_milestones');
select public.t_rate('13','green');
select is(public.t_all(),'["chapter:20000000-0000-4000-9000-000000000010"]'::jsonb,'for an existing student only what this save completed is news');
select is(public.t_codes(),'chapter:20000000-0000-4000-9000-000000000010 outcomes:1','and history is recorded without a word');
select public.t_admin('delete from public.user_milestones');
select public.t_paper(gen_random_uuid());
select is(public.t_all(),'["papers:1"]'::jsonb,'a first paper is news as well');
select public.t_admin('delete from public.user_milestones');
select is(public.t_all(),'[]'::jsonb,'looking before the first save reports no history as news');
select public.t_rate('21','green');
select is(public.t_all(),'["chapter:20000000-0000-4000-9000-000000000020"]'::jsonb,'and the save after it is news');
select public.t_admin('delete from public.user_milestones; delete from public.user_syllabus_progress');
select public.t_admin($q$create function public.t_broken() returns trigger language plpgsql as 'begin raise exception ''broken''; end';
  create trigger t_broken before insert on public.user_milestones for each row execute function public.t_broken()$q$);
select is(public.t_rate('12','green'),'green','a problem while starting the list never blocks the rating');

-- Recording is not showing
select public.t_admin('drop trigger t_broken on public.user_milestones; delete from public.user_syllabus_progress; delete from public.paper_attempts; delete from public.activity_events');
select public.t_rate('12','green');
select is(public.t_take(),'[]'::jsonb,'a device that looks on takes nothing');
select is(public.study_summary('UTC')->'waiting','["outcomes:1"]'::jsonb,'but records the achievement');
select is(public.t_take('outcomes:1'),'["outcomes:1"]'::jsonb,'the device that saved still gets it');
select public.t_rate('13','green');
select is(public.t_take('chapter:20000000-0000-4000-9000-000000000010'),'["chapter:20000000-0000-4000-9000-000000000010"]'::jsonb,'also when it asks first');
select is(public.t_take(),'[]'::jsonb,'and the device that looks on afterwards gets nothing');
select is(public.t_take('outcomes:100','streak:100','start','nonsense'),'[]'::jsonb,'asking for something never reached gives nothing');
select is(public.t_codes(),'chapter:20000000-0000-4000-9000-000000000010 outcomes:1','and adds nothing');
select public.t_paper(gen_random_uuid());
select is(public.take_milestones('{papers:1}','60000000-0000-4000-9000-000000000001')->'fresh','["papers:1"]'::jsonb,'a device takes an achievement');
select is(public.take_milestones('{papers:1}','60000000-0000-4000-9000-000000000001')->'fresh','["papers:1"]'::jsonb,'and gets the same answer again if the first was lost');
select is(public.take_milestones('{papers:1}','60000000-0000-4000-9000-000000000002')->'fresh','[]'::jsonb,'but no other device does');

-- Dates out of order: the days before yesterday's and tomorrow's date are there, then today's work joins them.
reset role;
create function public.t_gap(goal int) returns text language plpgsql security definer as $$ begin
  delete from public.activity_events; delete from public.user_milestones where milestone_code<>'start';
  insert into public.activity_events(user_id,event_type,study_date) select '00000000-0000-4000-9000-000000000001','study_day',
    private.study_date('UTC')-i from generate_series(-1,goal-2) i where i<>0;
  perform private.record_streaks('00000000-0000-4000-9000-000000000001');
  return (select coalesce(max(substr(milestone_code,8)::int),0) from public.user_milestones where milestone_code like 'streak:%'); end $$;
create temp table goals(goal int, before int, after int, summary jsonb);
grant all on goals to authenticated;
set local role authenticated;
do $$ declare goal int; n int := 0; b int; begin
  foreach goal in array array[7,14,30,60,100] loop
    n := n+1; b := public.t_gap(goal);
    perform public.t_rate('30',case when n%2=0 then 'red' else 'amber' end);
    insert into goals values (goal, b, (select max(substr(milestone_code,8)::int) from public.user_milestones where milestone_code like 'streak:%'), public.study_summary('UTC'));
  end loop; end $$;
select ok(before<goal and after=goal,'a date that arrives last completes a streak of '||goal||' days') from goals order by goal;
select is((select count(*)::int from goals where (summary->>'current')::int=goal and (summary->>'best')::int=goal),5,'and the summary shows the same length');

-- A problem with achievements keeps the day, and the achievement comes later
select public.t_past(6,1); select public.t_admin('delete from public.user_milestones where milestone_code<>''start''');
select public.t_admin('create trigger t_broken before insert on public.user_milestones for each row execute function public.t_broken()');
select is(public.t_rate('30','red'),'red','a problem while recording achievements never blocks the rating');
select is(public.t_days(),7::bigint,'and never removes the study day');
select is(public.t_codes(),'','the achievement is missing for now');
select public.t_admin('drop trigger t_broken on public.user_milestones');
select is(public.t_take(),'[]'::jsonb,'the next look at the achievements');
select is(public.study_summary('UTC')->'waiting'?'streak:7',true,'makes up for it');
select public.t_admin('delete from public.user_milestones where milestone_code<>''start''');
select public.t_past(8,1); select public.t_rate('30','amber');
select is(public.t_codes(),'streak:7','and so does the next study day, even past the goal');

-- After travelling west, tomorrow's date can be there already
select public.t_past(4,1); select public.t_admin($q$insert into public.activity_events(user_id,event_type,study_date) values ('00000000-0000-4000-9000-000000000001','study_day',private.study_date('UTC')+1)$q$);
select is((select streak::text from streak),'(4,4,5,5)','the streak that today can still extend is shown');
select public.t_rate('30','red');
select is((select streak::text from streak),'(6,6,6,6)','today joins both sides');
select ok(public.study_summary('UTC')->'days'?(public.study_summary('UTC')->>'today'),'and is among the days');
select public.t_past(1,-1);
select is((select streak::text from streak),'(1,1,1,1)','a later date alone is a streak of one');
select ok(not public.study_summary('UTC')->'days'?(public.study_summary('UTC')->>'today'),'and today is not done yet');

-- What no longer belongs to the student's work
select public.t_past();
select public.t_rate('10','red'); select public.t_rate('11','red');
select is(public.t_days(),0::bigint,'a chapter or subtopic is not an outcome');
select public.t_admin($q$update public.custom_syllabus_nodes set deleted_at=now() where id='20000000-0000-4000-9000-000000000021'$q$);
select public.t_rate('21','red'); select public.t_rate('21','amber');
select is(public.t_days(),0::bigint,'a deleted outcome does not count');
insert into public.paper_attempts(user_id,user_subject_id,client_operation_id,component_name_snapshot,score,max_marks,deleted_at)
values (auth.uid(),'10000000-0000-4000-9000-000000000001',gen_random_uuid(),'Paper 1',1,75,now());
select is(public.t_days(),0::bigint,'nor does a deleted paper');
select public.t_admin('update public.user_syllabus_progress set deleted_at=now()');
select public.t_admin('update public.user_syllabus_progress set confidence_status=''green''');
select public.t_admin('update public.user_syllabus_progress set confidence_status=''amber''');
select is(public.t_days(),0::bigint,'nor does a deleted rating');
select public.t_admin('update public.user_syllabus_progress set deleted_at=null; update public.user_subjects set deleted_at=now(), is_archived=true');
select public.t_rate('30','green'); select public.t_paper(gen_random_uuid());
select is(public.t_days(),0::bigint,'nor does work in a deleted subject');
select public.t_admin('update public.user_subjects set deleted_at=null');
select public.t_rate('30','red'); select public.t_paper(gen_random_uuid());
select public.t_admin('update public.calendar_events set completed_at=null, user_subject_id=''10000000-0000-4000-9000-000000000001''');
select public.t_finish(true);
select is(public.t_days(),0::bigint,'nor do a rating, paper or task in an archived subject');
select public.t_admin('update public.user_subjects set is_archived=false');
select public.t_finish(false); select public.t_finish(true);
select is(public.t_days(),1::bigint,'the same task counts in an active subject');

reset role;
update public.user_subjects set is_archived=true where id='10000000-0000-4000-9000-000000000001';
delete from public.user_milestones where milestone_code<>'start'; delete from public.activity_events;
set local role authenticated;
select is(public.t_all(),'[]'::jsonb,'archived subjects do not count');

-- Other accounts
select set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000002',true);
select is((select count(*)::int from public.activity_events)+(select count(*)::int from public.user_milestones),0,'another student sees none of this');
select is(public.study_summary('UTC')->'total','0'::jsonb,'nor in the summary');
select throws_ok($$select public.t_rate('12','red')$$,null,null,'and cannot rate for the first student');
select is(public.t_days(2),0::bigint,'so no day is recorded for them');
select set_config('request.jwt.claim.sub','',true);
select throws_ok($$select public.study_summary('UTC')$$,'42501',null,'no account, no summary');
select throws_ok($$select public.take_milestones('{}',null)$$,'42501',null,'and no achievements');
select * from finish();
rollback;
