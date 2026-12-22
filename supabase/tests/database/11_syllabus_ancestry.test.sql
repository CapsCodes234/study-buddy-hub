begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(5);
insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values ('00000000-0000-4000-9000-000000000001','bench-synthetic@example.test','authenticated','authenticated','{"provider":"email","providers":["email"]}','{}',now(),now());
insert into public.user_subjects(id,user_id,catalogue_subject_id)
select '10000000-0000-4000-9000-000000000001','00000000-0000-4000-9000-000000000001',id from public.catalogue_subjects where code='9709' limit 1;
set local role authenticated;
set local "request.jwt.claim.sub" = '00000000-0000-4000-9000-000000000001';
insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,node_type,title)
values ('20000000-0000-4000-9000-000000000001','00000000-0000-4000-9000-000000000001','10000000-0000-4000-9000-000000000001','learning_outcome','Root');

select is(
  (select prosecdef from pg_proc where oid='public.prevent_custom_syllabus_node_cycle()'::regprocedure),
  false,'ancestor lookups run under the caller identity');
select ok(not has_function_privilege('authenticated','public.prevent_custom_syllabus_node_cycle()','execute'),
  'the guard remains trigger-only');

select lives_ok($rows$
  insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,parent_id,node_type,title)
  select ('20000000-0000-4000-9000-'||lpad(n::text,12,'0'))::uuid,
    '00000000-0000-4000-9000-000000000001','10000000-0000-4000-9000-000000000001',
    ('20000000-0000-4000-9000-'||lpad((n-1)::text,12,'0'))::uuid,'learning_outcome','Example '||n
  from generate_series(2,32) n order by n
$rows$,'valid deep parent-first batch succeeds');

select throws_ok($rows$
  insert into public.custom_syllabus_nodes(id,user_id,user_subject_id,parent_id,node_type,title)
  values ('30000000-0000-4000-9000-000000000001','00000000-0000-4000-9000-000000000001',
    '10000000-0000-4000-9000-000000000001','30000000-0000-4000-9000-000000000001','learning_outcome','Loop')
$rows$, 'P0001','A custom syllabus node cannot be its own parent','reject self-parent');

reset role;
select throws_ok($rows$
  update public.custom_syllabus_nodes set parent_id='20000000-0000-4000-9000-000000000032'
  where id='20000000-0000-4000-9000-000000000001'
$rows$, 'P0001','Custom syllabus hierarchy cannot contain a cycle','reject reparenting to a deep descendant');
select * from finish();
rollback;
