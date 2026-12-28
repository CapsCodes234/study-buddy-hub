-- Study days, streaks and achievements that follow the account.
-- Adds one column, one index and functions. It changes no existing row, policy or table permission.
-- Design: docs/releases/v1.2.6/MIGRATION.md
set lock_timeout = '5s';

alter table public.activity_events
  add column study_date date,
  add constraint activity_events_study_day_dated check (event_type <> 'study_day' or study_date is not null);
-- One row for each account and local day, whatever is retried or runs at the same time.
create unique index activity_events_study_day_unique
  on public.activity_events (user_id, study_date) where event_type = 'study_day';

-- The local date of a server time. Real zones lie between 12 hours behind UTC and 14 ahead of it.
create function private.study_date(p_zone text, p_at timestamptz default now())
returns date language plpgsql stable security invoker set search_path = ''
as $$
declare
  world timestamp := p_at at time zone 'UTC';
  home timestamp;
begin
  begin
    home := p_at at time zone p_zone;
  exception when invalid_parameter_value then null;
  end;
  if home between world - interval '12 hours' and world + interval '14 hours' then return home::date; end if;
  return world::date;
end;
$$;

create function private.record_study_day()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  today date;
  streak integer;
begin
  -- Only the student's own work. Imports of an earlier backup use version 8 operation IDs, the app's saves version 4.
  if new.user_id is distinct from (select auth.uid())
    or (tg_op = 'INSERT' and substr(new.client_operation_id::text, 15, 1) = '8') then return null; end if;

  today := private.study_date((select timezone from public.user_preferences where user_id = new.user_id));
  insert into public.activity_events (user_id, event_type, entity_type, entity_id, study_date)
  values (new.user_id, 'study_day', tg_argv[0], new.id, today)
  on conflict (user_id, study_date) where event_type = 'study_day' do nothing;
  if not found then return null; end if;

  -- Consecutive dates, counted back from today, keep the same sum of date and position.
  select count(*) into streak from (
    select study_date + row_number() over (order by study_date desc)::integer as run
    from public.activity_events
    where user_id = new.user_id and event_type = 'study_day' and study_date <= today
    order by study_date desc limit 100
  ) days where run = today + 1;
  insert into public.user_milestones (user_id, milestone_code)
  select new.user_id, 'streak:' || goal from unnest(array[7, 14, 30, 60, 100]) goal
  where goal <= streak order by goal
  on conflict (user_id, milestone_code) do nothing;
  return null;
exception when others then
  -- Motivation is optional. The student's work is saved in any case.
  raise warning 'Study day not recorded: % %', sqlstate, sqlerrm;
  return null;
end;
$$;

create trigger progress_record_new_rating after insert on public.user_syllabus_progress
  for each row when (new.confidence_status is not null)
  execute function private.record_study_day('rating');
create trigger progress_record_changed_rating after update of confidence_status on public.user_syllabus_progress
  for each row when (new.confidence_status is not null and new.confidence_status is distinct from old.confidence_status)
  execute function private.record_study_day('rating');
create trigger attempts_record_paper after insert on public.paper_attempts
  for each row execute function private.record_study_day('paper');
create trigger events_record_finished_task after update of completed_at on public.calendar_events
  for each row when (old.completed_at is null and new.completed_at is not null)
  execute function private.record_study_day('task');

-- Streaks, the last 30 days and the achievements already recorded. Also remembers the device's time zone.
create function private.study_summary(p_zone text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := (select auth.uid());
  zone text;
  today date;
begin
  if owner_id is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select timezone into zone from public.user_preferences where user_id = owner_id;
  if p_zone is distinct from zone and exists (select from pg_catalog.pg_timezone_names where name = p_zone) then
    update public.user_preferences set timezone = p_zone where user_id = owner_id;
    zone := p_zone;
  end if;
  today := private.study_date(zone);

  return (
    with days as (
      select study_date, study_date - row_number() over (order by study_date)::integer as run
      from public.activity_events where user_id = owner_id and event_type = 'study_day'
    ), runs as (
      select count(*) as length, max(study_date) as last from days group by run
    ), codes as (
      select milestone_code as code, acknowledged_at from public.user_milestones where user_id = owner_id
    )
    select jsonb_build_object(
      'today', today,
      -- A streak lasts until the day after the last study day has ended.
      'current', coalesce((select length from runs where last >= today - 1 order by last desc limit 1), 0),
      'best', coalesce((select max(length) from runs), 0),
      'total', (select count(*) from days),
      'days', coalesce((select jsonb_agg(study_date order by study_date) from days where study_date > today - 30), '[]'),
      'started', exists (select from codes where code = 'start'),
      'waiting', exists (select from codes where acknowledged_at is null),
      'milestones', coalesce((select jsonb_agg(code order by code) from codes where code <> 'start'), '[]')
    )
  );
end;
$$;

-- Records what the student's saved records show and returns what is new, to one device only.
-- An outcome counts when it is rated green, a chapter or subject when all of its outcomes are.
-- The app works out the same in src/features/achievements/achievements.ts. Change both together.
create function private.take_milestones()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := (select auth.uid());
  zone text;
  first boolean;
  fresh jsonb;
begin
  if owner_id is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select timezone into zone from public.user_preferences where user_id = owner_id;
  -- What was reached before the first call is history. It is recorded and not reported.
  insert into public.user_milestones (user_id, milestone_code, acknowledged_at) values (owner_id, 'start', now())
  on conflict (user_id, milestone_code) do nothing;
  first := found;

  with subjects as (
    select id from public.user_subjects where user_id = owner_id and deleted_at is null and not is_archived
  ), outcomes as (
    select node.user_subject_id as subject,
      case when parent.node_type = 'subtopic' then upper.id else parent.id end as chapter,
      exists (select from public.user_syllabus_progress rated where rated.user_id = owner_id
        and rated.custom_syllabus_node_id = node.id and rated.deleted_at is null and rated.confidence_status = 'green') as confident
    from public.custom_syllabus_nodes node
    join subjects on subjects.id = node.user_subject_id
    left join public.custom_syllabus_nodes parent on parent.id = node.parent_id and parent.deleted_at is null
    left join public.custom_syllabus_nodes upper on upper.id = parent.parent_id and upper.deleted_at is null
    where node.user_id = owner_id and node.node_type = 'learning_outcome' and node.deleted_at is null
  ), papers as (
    select count(*) as marked from public.paper_attempts attempt join subjects on subjects.id = attempt.user_subject_id
    where attempt.user_id = owner_id and attempt.deleted_at is null and attempt.score is not null
  ), reached (code) as (
    select 'outcomes:' || goal from unnest(array[1, 10, 25, 50, 100]) goal where goal <= (select count(*) from outcomes where confident)
    union all select 'papers:' || goal from unnest(array[1, 5, 10, 25]) goal where goal <= (select marked from papers)
    union all select 'chapter:' || chapter from outcomes where chapter is not null group by chapter having bool_and(confident)
    union all select 'subject:' || subject from outcomes group by subject having bool_and(confident)
  ), added as (
    insert into public.user_milestones (user_id, milestone_code, acknowledged_at)
    select owner_id, code, now() from reached order by code
    on conflict (user_id, milestone_code) do nothing
    returning milestone_code as code
  ), taken as (
    -- Streaks, which are recorded with the study day. One from an earlier day is no longer news.
    update public.user_milestones set acknowledged_at = now()
    where user_id = owner_id and acknowledged_at is null
    returning milestone_code as code, achieved_at
  )
  select coalesce(jsonb_agg(code order by code), '[]') into fresh from (
    select code from added
    union all select code from taken where private.study_date(zone, achieved_at) = private.study_date(zone)
  ) news;
  return jsonb_build_object('fresh', case when first then '[]' else fresh end);
end;
$$;

create function public.study_summary(p_zone text) returns jsonb
language sql security invoker set search_path = ''
return private.study_summary(p_zone);
create function public.take_milestones() returns jsonb
language sql security invoker set search_path = ''
return private.take_milestones();

revoke all on function private.study_date, private.record_study_day, private.study_summary, public.study_summary,
  private.take_milestones, public.take_milestones from public, anon, authenticated;
grant execute on function private.study_summary, public.study_summary,
  private.take_milestones, public.take_milestones to authenticated;

reset lock_timeout;
