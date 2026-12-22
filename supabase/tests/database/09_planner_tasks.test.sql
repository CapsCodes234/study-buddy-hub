begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(13);

insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select ('00000000-0000-4000-9000-00000000000'||n)::uuid, 'planner'||n||'@example.test',
  'authenticated','authenticated','{"provider":"email","providers":["email"]}','{}',now(),now()
from generate_series(1,2) n;

insert into public.user_subjects (id,user_id,catalogue_subject_id)
select ('10000000-0000-4000-9000-00000000000'||n)::uuid,
  ('00000000-0000-4000-9000-00000000000'||n)::uuid,
  (select id from public.catalogue_subjects where code='9709' limit 1)
from generate_series(1,2) n;

insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,node_type,title)
select ('20000000-0000-4000-9000-00000000000'||n)::uuid,
  ('00000000-0000-4000-9000-00000000000'||n)::uuid,
  ('10000000-0000-4000-9000-00000000000'||n)::uuid,'learning_outcome','Practise'
from generate_series(1,2) n;

select set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000001',true);
set local role authenticated;
select ok(not has_function_privilege('anon','public.set_planner_completion(uuid,bigint,boolean)','EXECUTE'),
  'anonymous calls denied');
select ok(not has_schema_privilege('authenticated','private','usage'),'private schema stays closed');
select ok(not has_table_privilege('authenticated','public.calendar_events','update'),'no direct update grant');

insert into public.calendar_events (id,user_id,event_type,title,start_at,source_entity_type)
values ('30000000-0000-4000-9000-000000000001',auth.uid(),'other','Task',now(),'task'),
       ('30000000-0000-4000-9000-000000000002',auth.uid(),'study','Plan',now(),'paper_plan');
select is((select priority::int from public.calendar_events where title='Task'),1,'neutral default');
select lives_ok($$select public.save_planner_event('30000000-0000-4000-9000-000000000001',
  1,'Edited','',now()+interval '1 day',null,true,'UTC',2::smallint,true,15::smallint,
  '10000000-0000-4000-9000-000000000001','20000000-0000-4000-9000-000000000001')$$,'owner links and reschedules');
select is((select reminder_minutes::int from public.calendar_events where title='Edited'),15,'lead time persists');
select throws_ok($$select public.save_planner_event('30000000-0000-4000-9000-000000000001',
  2,'Edited','',now(),null,true,'UTC',1::smallint,true,null,
  '10000000-0000-4000-9000-000000000001','20000000-0000-4000-9000-000000000002')$$,
  '23503',null,'another owner’s outcome is rejected');
select throws_ok($$select public.set_planner_completion('30000000-0000-4000-9000-000000000001',1,true)$$,
  '40001',null,'stale task action rejected');
select ok((public.set_planner_completion('30000000-0000-4000-9000-000000000001',2,true)).completed_at is not null,
  'owner marks task complete');
select ok((public.set_planner_completion('30000000-0000-4000-9000-000000000001',3,false)).completed_at is null,
  'owner reopens task');
select throws_ok($$select public.set_planner_completion('30000000-0000-4000-9000-000000000002',1,true)$$,
  '40001',null,'paper plan stays under its own workflow');

select set_config('request.jwt.claim.sub','00000000-0000-4000-9000-000000000002',true);
select is((select count(*)::int from public.calendar_events),0,'no access to other account events');
select throws_ok($$select public.set_planner_completion('30000000-0000-4000-9000-000000000001',4,true)$$,
  '40001',null,'cannot complete another user’s task');
select * from finish();
rollback;
