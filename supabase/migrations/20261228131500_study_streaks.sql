-- Study days, streaks and achievements that follow the account.
-- Adds one column, one index, functions and triggers, and records what students have achieved so far.
-- It changes no existing row, policy or table permission.
-- It can run again: after supabase/ops/undo-study-streaks.sql, a copy with a new date brings everything back.
-- Design: docs/releases/v1.2.6/MIGRATION.md
-- For anything it still has to wait for. Shorter than the second after which PostgreSQL looks for deadlocks.
set lock_timeout = '500ms';
-- All tables at once or none. So it never keeps one from the students while it waits for another. It tries for 5 seconds.
do $$ begin
  for attempt in 1..50 loop
    begin
      lock table public.user_subjects, public.custom_syllabus_nodes, public.user_syllabus_progress, public.paper_attempts,
        public.calendar_events, public.activity_events in access exclusive mode nowait;
      return;
    exception when lock_not_available then perform pg_sleep(0.1);
    end;
  end loop;
  raise exception 'The tables are busy. Nothing has been changed. Run the migration again.' using errcode = '55P03';
end $$;
-- The locks have to last until the end. If something runs the statements one by one, it stops here, before any change.
do $$ begin
  if not exists (select from pg_locks where pid = pg_backend_pid() and mode = 'AccessExclusiveLock'
    and relation = 'public.user_subjects'::regclass) then
    raise exception 'Run the whole file as one transaction. Nothing has been changed.' using errcode = '25P01';
  end if;
end $$;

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

-- Adds the day of a save that counts as study, in the same transaction. The time limit is for a table that is locked as a whole.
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
returns table (code text, at timestamptz) language plpgsql stable security invoker set search_path = ''
-- After a large import PostgreSQL can believe for a while that the tables are still small. It would then compare every outcome
-- with every rating, which takes seconds instead of milliseconds. Without nested loops it can't: each join below is by an ID.
set enable_nestloop = off
as $$
#variable_conflict use_column
begin
  -- PL/pgSQL keeps the plan of this query for the next call. An SQL function would make a new one each time, and that takes
  -- longer than the query itself. Each table is limited to the student's own rows, for which it has an index.
  return query
  with subjects as (
    select id from public.user_subjects where user_id = p_user and deleted_at is null and not is_archived
  ), outcomes as (
    select node.user_subject_id as subject,
      case when parent.node_type = 'subtopic' then upper.id else parent.id end as chapter,
      -- Empty unless it is rated green. There is at most one live rating for each outcome.
      coalesce(rated.last_reviewed_at, rated.created_at) as at
    from public.custom_syllabus_nodes node
    join subjects on subjects.id = node.user_subject_id
    left join public.user_syllabus_progress rated on rated.custom_syllabus_node_id = node.id and rated.user_id = p_user
      and rated.deleted_at is null and rated.confidence_status = 'green'
    left join public.custom_syllabus_nodes parent on parent.id = node.parent_id and parent.user_id = p_user and parent.deleted_at is null
    left join public.custom_syllabus_nodes upper on upper.id = parent.parent_id and upper.user_id = p_user and upper.deleted_at is null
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
  union all select 'subject:' || subject, max(at) from outcomes group by subject having bool_and(at is not null);
end;
$$;

-- Records what the student has reached, as the last step of every change that can affect it. The triggers below wait until
-- the change is about to be committed. All of its work is done then, and nobody else can see it yet.
-- From here on the changes of one account finish one after the other. A lock for the account sees to that. PostgreSQL gives
-- it back only once the change is visible. So each change sees everything that was saved before it and nothing unfinished,
-- and what is new was reached by this change, alone or as the last of several.
-- It is the last lock a change takes. Whoever holds it needs nothing more that another change of the student could hold.
create or replace function private.record_milestones()
returns trigger language plpgsql security definer set search_path = ''
-- For the lock of the account. Only changes that have got this far hold it, and only for milliseconds.
set lock_timeout = '3s'
as $$
declare
  owner_id uuid := (select auth.uid());
  this_commit text := statement_timestamp()::text;
begin
  -- Only the student's own changes, and once for all rows of a change.
  if new.user_id is distinct from owner_id or current_setting('study.recorded', true) = this_commit then return null; end if;
  perform set_config('study.recorded', this_commit, true);
  begin
    -- The 1 keeps it apart from the lock of public.enforce_active_subject_limit(), which is taken earlier.
    perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 1));
  exception when others then
    raise warning 'Achievements not recorded: % %', sqlstate, sqlerrm;
    return null;
  end;
  -- A block of its own. PostgreSQL gives back what a failed block has locked, and the lock above has to last until the end.
  begin
    -- For anything else it might have to wait for. Shorter than the second after which PostgreSQL looks for deadlocks.
    set local lock_timeout = '500ms';
    -- A statement of its own, so it sees what was saved while this one waited.
    -- A study save is credited with its own time. A change to the syllabus or to a subject has a time of its own too, so no
    -- study save gets the credit. If recording failed earlier, a study save leaves the credit where it belongs.
    insert into public.user_milestones (user_id, milestone_code, achieved_at)
    select owner_id, code, case tg_argv[0] when 'study' then least(at, now()) else now() end
    from private.reached_milestones(owner_id) order by code
    on conflict (user_id, milestone_code) do nothing;
  exception when others then
    -- Motivation is optional. The student's work is saved in any case. The next change or summary makes up for this.
    raise warning 'Achievements not recorded: % %', sqlstate, sqlerrm;
  end;
  return null;
end;
$$;

-- Everything that private.reached_milestones() reads. What takes away is included, so that the order is always the real one.
-- The first of these triggers records for the whole change, and its word decides whose time counts. The functions that change
-- the syllabus write to outcomes or subjects first, and to the ratings and papers in them later.
drop trigger if exists progress_milestones_new on public.user_syllabus_progress;
create constraint trigger progress_milestones_new after insert on public.user_syllabus_progress
  deferrable initially deferred for each row when (new.confidence_status = 'green')
  execute function private.record_milestones('study');
drop trigger if exists progress_milestones_changed on public.user_syllabus_progress;
create constraint trigger progress_milestones_changed after update on public.user_syllabus_progress
  deferrable initially deferred for each row when (old.confidence_status = 'green' or new.confidence_status = 'green')
  execute function private.record_milestones('study');
drop trigger if exists attempts_milestones on public.paper_attempts;
create constraint trigger attempts_milestones after insert or update of deleted_at on public.paper_attempts
  deferrable initially deferred for each row execute function private.record_milestones('study');
drop trigger if exists events_milestones on public.activity_events;
create constraint trigger events_milestones after insert on public.activity_events
  deferrable initially deferred for each row when (new.event_type = 'study_day')
  execute function private.record_milestones('study');
drop trigger if exists nodes_milestones_new on public.custom_syllabus_nodes;
create constraint trigger nodes_milestones_new after insert on public.custom_syllabus_nodes
  deferrable initially deferred for each row when (new.node_type = 'learning_outcome')
  execute function private.record_milestones('change');
drop trigger if exists nodes_milestones_changed on public.custom_syllabus_nodes;
create constraint trigger nodes_milestones_changed after update on public.custom_syllabus_nodes
  deferrable initially deferred for each row
  when ((old.deleted_at, old.parent_id, old.node_type) is distinct from (new.deleted_at, new.parent_id, new.node_type))
  execute function private.record_milestones('change');
drop trigger if exists subjects_milestones on public.user_subjects;
create constraint trigger subjects_milestones after update of deleted_at, is_archived on public.user_subjects
  deferrable initially deferred for each row execute function private.record_milestones('change');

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

-- Returns the streaks, the last days and all achievements. Nothing here can be used up: an answer that is lost, repeated
-- or read by another device changes nothing. It waits for no lock of the account.
create or replace function private.study_summary()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := (select auth.uid());
  today date := private.study_date();
begin
  if owner_id is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  -- Normally nothing is missing. This makes up for a change whose recording failed, with the time of the save that earned it.
  -- Always in the same order, so two devices can't block each other.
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

-- What students have reached up to now, with the times of the saves it came from. The locks from the beginning still keep
-- their changes out. So nothing is missing from here on, and whatever is new after a change was reached by it.
insert into public.user_milestones (user_id, milestone_code, achieved_at)
select student.user_id, reached.code, reached.at
from (select user_id from public.user_subjects union select user_id from public.activity_events) student
  cross join lateral private.reached_milestones(student.user_id) reached
on conflict (user_id, milestone_code) do nothing;

revoke all on function private.study_date, private.record_study_day, private.reached_milestones,
  private.record_milestones, private.stamp_paper, private.study_summary, public.study_summary from public, anon, authenticated;
grant execute on function private.study_summary, public.study_summary to authenticated;

reset lock_timeout;
