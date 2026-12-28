-- Study days, streaks and achievements that follow the account.
-- Adds one column, one index, functions and triggers. It changes no existing row, policy or table permission.
-- It can run again: after supabase/ops/undo-study-streaks.sql, a copy with a new date brings everything back.
-- Design: docs/releases/v1.2.6/MIGRATION.md
-- Saves wait while this waits for a busy table. 2 seconds for each of the four tables stay within their own limit of 8.
set lock_timeout = '2s';

alter table public.activity_events add column if not exists study_date date;
alter table public.activity_events
  drop constraint if exists activity_events_study_day_dated,
  add constraint activity_events_study_day_dated check (event_type <> 'study_day' or study_date is not null);
-- One row for each account and local day, whatever is retried or runs at the same time.
create unique index if not exists activity_events_study_day_unique
  on public.activity_events (user_id, study_date) where event_type = 'study_day';

-- The local date of a server time. Real zones lie between 12 hours behind UTC and 14 ahead of it.
create or replace function private.study_date(p_zone text, p_at timestamptz default now())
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

-- One writer of days and achievements for each account. Whoever waits then sees what the other one saved,
-- so two dates that arrive at the same moment can't both miss the streak they complete together.
-- Always taken before the first such write. Without this order, two saves could wait for each other.
create or replace function private.lock_study(p_user uuid)
returns void language sql volatile security invoker set search_path = ''
return pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('study-streaks:' || p_user, 0));

-- What the saved records show now. An outcome counts when it is rated green, a chapter or subject when all of
-- its outcomes are. The app works out the same in src/features/achievements/achievements.ts. Change both together.
create or replace function private.reached_milestones(p_user uuid)
returns table (code text) language sql stable security invoker set search_path = ''
as $$
  with subjects as (
    select id from public.user_subjects where user_id = p_user and deleted_at is null and not is_archived
  ), outcomes as (
    select node.user_subject_id as subject,
      case when parent.node_type = 'subtopic' then upper.id else parent.id end as chapter,
      exists (select from public.user_syllabus_progress rated where rated.user_id = p_user
        and rated.custom_syllabus_node_id = node.id and rated.deleted_at is null and rated.confidence_status = 'green') as confident
    from public.custom_syllabus_nodes node
    join subjects on subjects.id = node.user_subject_id
    left join public.custom_syllabus_nodes parent on parent.id = node.parent_id and parent.deleted_at is null
    left join public.custom_syllabus_nodes upper on upper.id = parent.parent_id and upper.deleted_at is null
    where node.user_id = p_user and node.node_type = 'learning_outcome' and node.deleted_at is null
  ), papers as (
    select count(*) as marked from public.paper_attempts attempt join subjects on subjects.id = attempt.user_subject_id
    where attempt.user_id = p_user and attempt.deleted_at is null and attempt.score is not null
  )
  select 'outcomes:' || goal from unnest(array[1, 10, 25, 50, 100]) goal where goal <= (select count(*) from outcomes where confident)
  union all select 'papers:' || goal from unnest(array[1, 5, 10, 25]) goal where goal <= (select marked from papers)
  union all select 'chapter:' || chapter from outcomes where chapter is not null group by chapter having bool_and(confident)
  union all select 'subject:' || subject from outcomes group by subject having bool_and(confident)
$$;

-- The first time, everything the records show is history: stored as already announced. Needs the lock.
create or replace function private.start_milestones(p_user uuid)
returns void language plpgsql volatile security invoker set search_path = ''
as $$
begin
  insert into public.user_milestones (user_id, milestone_code, acknowledged_at) values (p_user, 'start', now())
  on conflict (user_id, milestone_code) do nothing;
  if not found then return; end if;
  insert into public.user_milestones (user_id, milestone_code, acknowledged_at)
  select p_user, code, now() from private.reached_milestones(p_user)
  on conflict (user_id, milestone_code) do nothing;
end;
$$;

-- Adds every streak achievement the recorded days show, in whatever order the days arrived. Needs the lock.
create or replace function private.record_streaks(p_user uuid)
returns void language sql volatile security invoker set search_path = ''
as $$
  insert into public.user_milestones (user_id, milestone_code)
  select p_user, 'streak:' || goal from unnest(array[7, 14, 30, 60, 100]) goal
  where goal <= (
    -- Consecutive dates keep the same difference between date and position.
    select max(length) from (
      select count(*) as length from (
        select study_date - row_number() over (order by study_date)::integer as run
        from public.activity_events where user_id = p_user and event_type = 'study_day'
      ) days group by run
    ) runs
  ) order by goal
  on conflict (user_id, milestone_code) do nothing
$$;

-- Runs before a rating or paper is stored, so that work done before the first look at the achievements is news, not history.
create or replace function private.begin_milestones()
returns trigger language plpgsql security definer set search_path = '' set lock_timeout = '1s'
as $$
begin
  if new.user_id is distinct from (select auth.uid())
    or (tg_op = 'INSERT' and substr(new.client_operation_id::text, 15, 1) = '8')
    or exists (select from public.user_milestones where user_id = new.user_id and milestone_code = 'start') then return new; end if;
  perform private.lock_study(new.user_id);
  perform private.start_milestones(new.user_id);
  return new;
exception when others then
  raise warning 'Achievements not started: % %', sqlstate, sqlerrm;
  return new;
end;
$$;

create or replace function private.record_study_day()
returns trigger language plpgsql security definer set search_path = '' set lock_timeout = '1s'
as $$
declare
  today date;
begin
  -- Only the student's own work. Imports of an earlier backup use version 8 operation IDs, the app's saves version 4.
  if new.user_id is distinct from (select auth.uid())
    or (tg_op = 'INSERT' and substr(new.client_operation_id::text, 15, 1) = '8') then return null; end if;

  begin
    -- Only work on something the student still studies: not deleted, not archived, and an outcome rather than a chapter.
    if new.deleted_at is not null then return null; end if;
    if (tg_argv[0] <> 'task' or new.user_subject_id is not null) and not exists (
      select from public.user_subjects where id = new.user_subject_id and user_id = new.user_id
        and deleted_at is null and not is_archived) then return null; end if;
    if tg_argv[0] = 'rating' then
      if not exists (
        select from public.custom_syllabus_nodes where id = new.custom_syllabus_node_id and user_id = new.user_id
          and user_subject_id = new.user_subject_id and node_type = 'learning_outcome' and deleted_at is null
        union all
        select from public.syllabus_nodes where id = new.syllabus_node_id and node_type = 'learning_outcome') then return null; end if;
    end if;

    today := private.study_date((select timezone from public.user_preferences where user_id = new.user_id));
    if exists (select from public.activity_events
      where user_id = new.user_id and event_type = 'study_day' and study_date = today) then return null; end if;
    begin
      perform private.lock_study(new.user_id);
    exception when lock_not_available then null; -- The day matters more. Its streak is added at the next chance.
    end;
    insert into public.activity_events (user_id, event_type, entity_type, entity_id, study_date)
    values (new.user_id, 'study_day', tg_argv[0], new.id, today)
    on conflict (user_id, study_date) where event_type = 'study_day' do nothing;
  exception when others then
    -- Motivation is optional. The student's work is saved in any case.
    raise warning 'Study day not recorded: % %', sqlstate, sqlerrm;
    return null;
  end;

  -- Apart from the day, so a problem here can't take the day with it. The next day or take_milestones() makes up for it.
  begin
    perform private.record_streaks(new.user_id);
  exception when others then
    raise warning 'Streak achievements not recorded yet: % %', sqlstate, sqlerrm;
  end;
  return null;
end;
$$;

drop trigger if exists progress_begin_new_rating on public.user_syllabus_progress;
create trigger progress_begin_new_rating before insert on public.user_syllabus_progress
  for each row when (new.confidence_status is not null)
  execute function private.begin_milestones();
drop trigger if exists progress_begin_changed_rating on public.user_syllabus_progress;
create trigger progress_begin_changed_rating before update of confidence_status on public.user_syllabus_progress
  for each row when (new.confidence_status is not null and new.confidence_status is distinct from old.confidence_status)
  execute function private.begin_milestones();
drop trigger if exists attempts_begin_paper on public.paper_attempts;
create trigger attempts_begin_paper before insert on public.paper_attempts
  for each row execute function private.begin_milestones();

drop trigger if exists progress_record_new_rating on public.user_syllabus_progress;
create trigger progress_record_new_rating after insert on public.user_syllabus_progress
  for each row when (new.confidence_status is not null)
  execute function private.record_study_day('rating');
drop trigger if exists progress_record_changed_rating on public.user_syllabus_progress;
create trigger progress_record_changed_rating after update of confidence_status on public.user_syllabus_progress
  for each row when (new.confidence_status is not null and new.confidence_status is distinct from old.confidence_status)
  execute function private.record_study_day('rating');
drop trigger if exists attempts_record_paper on public.paper_attempts;
create trigger attempts_record_paper after insert on public.paper_attempts
  for each row execute function private.record_study_day('paper');
drop trigger if exists events_record_finished_task on public.calendar_events;
create trigger events_record_finished_task after update of completed_at on public.calendar_events
  for each row when (old.completed_at is null and new.completed_at is not null)
  execute function private.record_study_day('task');

-- Streaks, the last days and the achievements already recorded. Also remembers the device's time zone.
create or replace function private.study_summary(p_zone text)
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
      -- A streak lasts until the day after its last study day has ended. After travelling west a day later than today
      -- can be recorded. It belongs to the streak it touches. Apart from that, the streak that today can extend comes first.
      'current', coalesce((select length from runs where last >= today - 1 order by last limit 1), 0),
      'best', coalesce((select max(length) from runs), 0),
      'total', (select count(*) from days),
      'days', coalesce((select jsonb_agg(study_date order by study_date) from days where study_date > today - 30), '[]'),
      'started', exists (select from codes where code = 'start'),
      'waiting', coalesce((select jsonb_agg(code order by code) from codes where acknowledged_at is null), '[]'),
      'milestones', coalesce((select jsonb_agg(code order by code) from codes where code <> 'start'), '[]')
    )
  );
end;
$$;

-- Records what the student's saved records show, then hands the device what it asks to show.
-- Recording and showing are separate. A device that only looks on sends no codes, so it takes nothing from the device
-- whose save earned the achievement. Codes can only be asked for, never added. The device's random ID lets it ask again
-- if an answer was lost.
create or replace function private.take_milestones(p_show text[], p_device uuid)
returns jsonb language plpgsql security definer set search_path = '' set lock_timeout = '5s'
as $$
declare
  owner_id uuid := (select auth.uid());
  zone text;
  fresh jsonb;
begin
  if owner_id is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  perform private.lock_study(owner_id);
  perform private.start_milestones(owner_id);
  insert into public.user_milestones (user_id, milestone_code)
  select owner_id, code from private.reached_milestones(owner_id) order by code
  on conflict (user_id, milestone_code) do nothing;
  perform private.record_streaks(owner_id);

  select timezone into zone from public.user_preferences where user_id = owner_id;
  with taken as (
    update public.user_milestones set acknowledged_at = coalesce(acknowledged_at, now()),
      metadata = metadata || jsonb_build_object('device', p_device)
    where user_id = owner_id and milestone_code = any(p_show)
      and (acknowledged_at is null or metadata ->> 'device' = p_device::text)
    returning milestone_code as code, achieved_at
  )
  select coalesce(jsonb_agg(code order by code), '[]') into fresh from taken
  -- A streak is news on the day it was reached, and for a moment after midnight.
  where code not like 'streak:%' or achieved_at > now() - interval '15 minutes'
    or private.study_date(zone, achieved_at) = private.study_date(zone);
  return jsonb_build_object('fresh', fresh);
end;
$$;

create or replace function public.study_summary(p_zone text) returns jsonb
language sql security invoker set search_path = ''
return private.study_summary(p_zone);
create or replace function public.take_milestones(p_show text[], p_device uuid) returns jsonb
language sql security invoker set search_path = ''
return private.take_milestones(p_show, p_device);

revoke all on function private.study_date, private.lock_study, private.reached_milestones, private.start_milestones,
  private.record_streaks, private.begin_milestones, private.record_study_day, private.study_summary, public.study_summary,
  private.take_milestones, public.take_milestones from public, anon, authenticated;
grant execute on function private.study_summary, public.study_summary,
  private.take_milestones, public.take_milestones to authenticated;

reset lock_timeout;
