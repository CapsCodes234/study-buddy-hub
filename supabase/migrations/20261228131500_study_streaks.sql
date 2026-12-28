-- Study days, streaks and achievements that follow the account.
-- Adds one column, one index, functions and triggers. It changes no existing row, policy or table permission.
-- It can run again: after supabase/ops/undo-study-streaks.sql, a copy with a new date brings everything back.
-- Design: docs/releases/v1.2.6/MIGRATION.md
-- Saves wait while this waits for a busy table. 1 second for each of the six tables stays within their own limit of 8.
set lock_timeout = '1s';

alter table public.activity_events add column if not exists study_date date;
alter table public.activity_events
  drop constraint if exists activity_events_study_day_dated,
  add constraint activity_events_study_day_dated check (event_type <> 'study_day' or study_date is not null);
-- Not unique on purpose. Two saves at the same moment may both store their day, so neither has to wait for the other
-- or loses its day if the other one is undone. Every date is counted once.
create index if not exists activity_events_study_days
  on public.activity_events (user_id, study_date) where event_type = 'study_day';

-- The student's date at a server time. The app sends the device's time zone with each request that needs a date, so
-- nothing about it is remembered between requests or shared by devices. Without a real zone, as from older versions of
-- the app, it is UTC. Real zones lie between 12 hours behind UTC and 14 ahead of it.
create or replace function private.study_date(p_at timestamptz default now())
returns date language plpgsql stable security invoker set search_path = ''
as $$
declare
  world timestamp := p_at at time zone 'UTC';
  home timestamp;
begin
  begin
    home := p_at at time zone (nullif(current_setting('request.headers', true), '')::json ->> 'x-time-zone');
  exception when others then null;
  end;
  if home between world - interval '12 hours' and world + interval '14 hours' then return home::date; end if;
  return world::date;
end;
$$;

-- Adds the day of a save that counts as study. That is all that happens inside the student's save: achievements are
-- worked out later, from what is stored, at the latest before that changes. The time limit is for a table that is locked as a whole.
create or replace function private.record_study_day()
returns trigger language plpgsql security definer set search_path = '' set lock_timeout = '1s'
as $$
declare
  today date;
begin
  -- Only the student's own work. Imports of an earlier backup use version 8 operation IDs, the app's saves version 4.
  if new.user_id is distinct from (select auth.uid()) or new.deleted_at is not null
    or (tg_op = 'INSERT' and substr(new.client_operation_id::text, 15, 1) = '8') then return null; end if;
  -- Only work on something the student still studies: not deleted, not archived, and an outcome rather than a chapter.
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

  today := private.study_date();
  insert into public.activity_events (user_id, event_type, entity_type, entity_id, study_date)
  select new.user_id, 'study_day', tg_argv[0], new.id, today
  where not exists (select from public.activity_events
    where user_id = new.user_id and event_type = 'study_day' and study_date = today);
  return null;
exception when others then
  -- Motivation is optional. The student's work is saved in any case.
  raise warning 'Study day not recorded: % %', sqlstate, sqlerrm;
  return null;
end;
$$;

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

-- What the stored records show now, each with the time of the save that earned it. All rows of one save carry the same
-- time, so the app recognises an achievement of its own save by it, whoever asks first and however often.
-- An outcome counts when it is rated green, a chapter or subject when all of its outcomes are.
-- The app works out the same in src/features/achievements/achievements.ts, except for streaks. Change both together.
create or replace function private.reached_milestones(p_user uuid)
returns table (code text, at timestamptz) language sql stable security invoker set search_path = ''
as $$
  with subjects as (
    select id from public.user_subjects where user_id = p_user and deleted_at is null and not is_archived
  ), outcomes as (
    select node.user_subject_id as subject,
      case when parent.node_type = 'subtopic' then upper.id else parent.id end as chapter,
      -- Empty unless it is rated green. A subject has at most one live rating for each outcome.
      coalesce(rated.last_reviewed_at, rated.created_at) as at
    from public.custom_syllabus_nodes node
    join subjects on subjects.id = node.user_subject_id
    left join public.user_syllabus_progress rated on rated.user_id = p_user and rated.user_subject_id = node.user_subject_id
      and rated.custom_syllabus_node_id = node.id and rated.deleted_at is null and rated.confidence_status = 'green'
    left join public.custom_syllabus_nodes parent on parent.id = node.parent_id and parent.deleted_at is null
    left join public.custom_syllabus_nodes upper on upper.id = parent.parent_id and upper.deleted_at is null
    where node.user_id = p_user and node.node_type = 'learning_outcome' and node.deleted_at is null
  ), days as (
    -- Consecutive dates keep the same difference between date and position.
    select study_date, min(occurred_at) as at, study_date - row_number() over (order by study_date)::integer as run
    from public.activity_events where user_id = p_user and event_type = 'study_day' group by study_date
  ), counted as (
    select 'outcomes' as kind, row_number() over (order by at) as place, at from outcomes where at is not null
    union all
    select 'papers', row_number() over (order by attempt.created_at), attempt.created_at
    from public.paper_attempts attempt join subjects on subjects.id = attempt.user_subject_id
    where attempt.user_id = p_user and attempt.deleted_at is null and attempt.score is not null
    union all
    -- Dates can arrive out of order. A streak is reached by whichever of its days was stored last.
    select 'streak', row_number() over dates, max(at) over dates from days window dates as (partition by run order by study_date)
  )
  select kind || ':' || place, min(at) from counted
  where (kind = 'outcomes' and place in (1, 10, 25, 50, 100)) or (kind = 'papers' and place in (1, 5, 10, 25))
    or (kind = 'streak' and place in (7, 14, 30, 60, 100))
  group by kind, place
  union all select 'chapter:' || chapter, max(at) from outcomes where chapter is not null group by chapter having bool_and(at is not null)
  union all select 'subject:' || subject, max(at) from outcomes group by subject having bool_and(at is not null)
$$;

-- Whatever takes away or adds what achievements are worked out from, first records what the student has reached. So a rating
-- can be reversed, a paper deleted or a subject archived without losing an achievement that no device has asked for yet.
-- A change to the syllabus or to a subject also records what it completed itself, with its own time. Otherwise the next
-- summary would credit an earlier study save with it.
create or replace function private.keep_milestones()
returns trigger language plpgsql security definer set search_path = ''
-- Shorter than the second after which PostgreSQL looks for deadlocks. So this gives up first, and no work is refused.
set lock_timeout = '500ms'
as $$
declare
  owner_id uuid := (select auth.uid());
begin
  if owner_id is null then return new; end if;
  -- Together with its subject or outcome a record goes last. What it earned has been recorded by then.
  if tg_level = 'ROW' then
    if not exists (select from public.user_subjects where id = old.user_subject_id and deleted_at is null) then return new; end if;
    if tg_table_name = 'user_syllabus_progress' then
      if exists (select from public.custom_syllabus_nodes
        where id = old.custom_syllabus_node_id and deleted_at is not null) then return new; end if;
    end if;
  end if;
  insert into public.user_milestones (user_id, milestone_code, achieved_at)
  select owner_id, code, case tg_when when 'AFTER' then now() else at end
  from private.reached_milestones(owner_id) order by code
  on conflict (user_id, milestone_code) do nothing;
  return new;
exception when others then
  raise warning 'Achievements not recorded: % %', sqlstate, sqlerrm;
  return new;
end;
$$;

drop trigger if exists progress_keep_milestones on public.user_syllabus_progress;
create trigger progress_keep_milestones before update on public.user_syllabus_progress
  for each row when (old.confidence_status = 'green' and old.deleted_at is null)
  execute function private.keep_milestones();
drop trigger if exists attempts_keep_milestones on public.paper_attempts;
create trigger attempts_keep_milestones before update of deleted_at on public.paper_attempts
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.keep_milestones();
drop trigger if exists nodes_keep_milestones on public.custom_syllabus_nodes;
create trigger nodes_keep_milestones before insert or update of deleted_at, parent_id, node_type on public.custom_syllabus_nodes
  for each statement execute function private.keep_milestones();
drop trigger if exists nodes_keep_completed on public.custom_syllabus_nodes;
create trigger nodes_keep_completed after update of deleted_at, parent_id, node_type on public.custom_syllabus_nodes
  for each statement execute function private.keep_milestones();
drop trigger if exists subjects_keep_milestones on public.user_subjects;
create trigger subjects_keep_milestones before update of deleted_at, is_archived on public.user_subjects
  for each statement execute function private.keep_milestones();
drop trigger if exists subjects_keep_completed on public.user_subjects;
create trigger subjects_keep_completed after update of deleted_at, is_archived on public.user_subjects
  for each statement execute function private.keep_milestones();

-- A student may insert papers directly, so the time of the save must not come from the request. The date of the paper is
-- another column and stays the student's. A restored backup, which runs without a student, keeps its times.
create or replace function private.stamp_paper()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then new.created_at := now(); end if;
  return new;
end;
$$;
drop trigger if exists attempts_stamp_paper on public.paper_attempts;
create trigger attempts_stamp_paper before insert on public.paper_attempts
  for each row execute function private.stamp_paper();

-- Records what has been reached, then returns the streaks, the last days and all achievements. Nothing here can be used
-- up: an answer that is lost, repeated or read by another device changes nothing. If it fails, the next call makes up for it.
create or replace function private.study_summary()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := (select auth.uid());
  today date := private.study_date();
begin
  if owner_id is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  -- An achievement is recorded once for the account and stays. Always in the same order, so two devices can't block each other.
  insert into public.user_milestones (user_id, milestone_code, achieved_at)
  select owner_id, code, at from private.reached_milestones(owner_id) order by code
  on conflict (user_id, milestone_code) do nothing;

  return (
    with days as (
      select study_date, study_date - row_number() over (order by study_date)::integer as run
      from public.activity_events where user_id = owner_id and event_type = 'study_day' group by study_date
    ), runs as (
      select count(*) as length, max(study_date) as last from days group by run
    )
    select jsonb_build_object(
      'today', today,
      -- A streak lasts until the day after its last study day has ended. After travelling west a day later than today
      -- can be recorded. It belongs to the streak it touches. Apart from that, the streak that today can extend comes first.
      'current', coalesce((select length from runs where last >= today - 1 order by last limit 1), 0),
      'best', coalesce((select max(length) from runs), 0),
      'total', (select count(*) from days),
      'days', coalesce((select jsonb_agg(study_date order by study_date) from days where study_date > today - 30), '[]'),
      'milestones', coalesce((select jsonb_object_agg(milestone_code, achieved_at) from public.user_milestones where user_id = owner_id), '{}')
    )
  );
end;
$$;

create or replace function public.study_summary() returns jsonb
language sql security invoker set search_path = ''
return private.study_summary();

revoke all on function private.study_date, private.record_study_day, private.reached_milestones,
  private.keep_milestones, private.stamp_paper, private.study_summary, public.study_summary from public, anon, authenticated;
grant execute on function private.study_summary, public.study_summary to authenticated;

reset lock_timeout;
