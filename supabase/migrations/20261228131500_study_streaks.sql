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
-- Not unique on purpose. Saves normally take turns and store a date once. If one of them couldn't get its turn, two may store the
-- same date, and neither fails because of the other. Every date is counted once.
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

-- The turn of a change, as its last step. PostgreSQL runs the triggers below when the change is about to be committed. All of its
-- work is done then, and nobody else can see it yet. From here on the changes of one account finish one after the other. A lock for
-- the account sees to that. PostgreSQL gives it back only once the change is visible. So each change sees everything that was saved
-- before it and nothing unfinished.
-- It is the last lock that other changes of the student can hold as well. Whoever has it needs nothing more from them.
-- Call it outside of any block that catches errors: PostgreSQL gives back what a failed block has locked.
create or replace function private.take_turn(p_user uuid)
returns boolean language plpgsql security definer set search_path = ''
-- Counts for the whole wait. Only changes that have got this far hold the lock, normally for milliseconds.
set lock_timeout = '3s'
as $$
declare
  this_commit text := statement_timestamp()::text;
begin
  -- One try for each change, whatever it contains.
  if current_setting('study.turn', true) = this_commit || ' had' then return true; end if;
  if current_setting('study.turn', true) = this_commit || ' missed' then return false; end if;
  begin
    -- The 1 keeps it apart from the lock of public.enforce_active_subject_limit(), which is taken earlier.
    perform pg_advisory_xact_lock(hashtextextended(p_user::text, 1));
  exception when others then
    raise warning 'Achievements not recorded, the turn of this change did not come: % %', sqlstate, sqlerrm;
    perform set_config('study.turn', this_commit || ' missed', true);
    return false;
  end;
  perform set_config('study.turn', this_commit || ' had', true);
  return true;
end;
$$;

-- What the stored records show now, each with the time of the save that earned it. All rows of one save carry the same
-- time, so the app recognises an achievement of its own save by it, whoever asks first and however often.
-- An outcome counts when it is rated green, a chapter or subject when all of its outcomes are.
-- The app works out the same in src/features/achievements/achievements.ts. Change both together.
create or replace function private.reached_milestones(p_user uuid)
returns table (code text, at timestamptz) language plpgsql stable security invoker set search_path = ''
-- After a large import PostgreSQL can believe for a while that the tables are still small. It then tends to compare every outcome
-- with every rating, which takes seconds instead of milliseconds. This steers it away from such nested loops. It doesn't rule
-- them out, but each join below is by an ID, so there is another way.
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
  ), counted as (
    select 'outcomes' as kind, row_number() over (order by at) as place, at from outcomes where at is not null
    union all
    select 'papers', row_number() over (order by attempt.created_at), attempt.created_at
    from public.paper_attempts attempt join subjects on subjects.id = attempt.user_subject_id
    where attempt.user_id = p_user and attempt.deleted_at is null and attempt.score is not null
  )
  select kind || ':' || place, min(at) from counted
  where (kind = 'outcomes' and place in (1, 10, 25, 50, 100)) or (kind = 'papers' and place in (1, 5, 10, 25))
  group by kind, place
  union all select 'chapter:' || chapter, max(at) from outcomes where chapter is not null group by chapter having bool_and(at is not null)
  union all select 'subject:' || subject, max(at) from outcomes group by subject having bool_and(at is not null);
end;
$$;

-- The same for streaks. They depend on nothing but the stored days, and those stay.
create or replace function private.reached_streaks(p_user uuid)
returns table (code text, at timestamptz) language sql stable security invoker set search_path = ''
as $$
  with days as (
    -- Consecutive dates keep the same difference between date and position.
    select study_date, min(occurred_at) as at, study_date - row_number() over (order by study_date)::integer as run
    from public.activity_events where user_id = p_user and event_type = 'study_day' group by study_date
  ), counted as (
    -- Dates can arrive out of order. A streak is reached by whichever of its days was stored last.
    select row_number() over dates as place, max(at) over dates as at from days window dates as (partition by run order by study_date)
  )
  select 'streak:' || place, min(at) from counted where place in (7, 14, 30, 60, 100) group by place;
$$;

-- Adds the day of a change that counts as study, and the streak it completes. Whether it counts is decided when its turn has come,
-- from the records as they are then. An earlier answer could be overtaken by another device that archives the subject, for example.
-- Until then PostgreSQL keeps the changed row with the waiting trigger, and the request its time, its time zone and its student.
create or replace function private.record_study_day()
returns trigger language plpgsql security definer set search_path = ''
-- For a table that is locked as a whole.
set lock_timeout = '1s'
as $$
declare
  this_commit text := statement_timestamp()::text;
  today date;
  in_turn boolean;
  work_subject uuid;
begin
  -- Only the student's own work. Imports of an earlier backup use version 8 operation IDs, the app's saves version 4.
  -- And one try for each change: if it fails, its other rows don't wait as well.
  if new.user_id is distinct from (select auth.uid())
    or (tg_op = 'INSERT' and substr(new.client_operation_id::text, 15, 1) = '8')
    or current_setting('study.day_failed', true) = this_commit then return null; end if;
  today := private.study_date();
  begin
    -- A stored day stays, whatever happens to the work. Then there is nothing to decide, and no turn to wait for.
    if exists (select from public.activity_events
      where user_id = new.user_id and event_type = 'study_day' and study_date = today) then return null; end if;
    -- The other tables that this kind of work needs. Waiting for them now keeps the turn free for others. What only another kind
    -- of work needs is left alone here and below, so it can't cost the day if something has locked it.
    if new.user_subject_id is not null then lock table public.user_subjects in access share mode; end if;
    if tg_argv[0] = 'rating' then lock table public.custom_syllabus_nodes, public.syllabus_nodes in access share mode; end if;
    lock table public.activity_events in row exclusive mode;
  exception when others then
    raise warning 'Study day not recorded: % %', sqlstate, sqlerrm;
    perform set_config('study.day_failed', this_commit, true);
    return null;
  end;
  in_turn := private.take_turn(new.user_id);
  -- If the turn didn't come, the day is judged by what can be seen now. It isn't lost because other changes take too long.
  begin
    set local lock_timeout = '500ms';
    -- The work has to be there still, as this change leaves it.
    if tg_argv[0] = 'rating' then
      select rating.user_subject_id into work_subject from public.user_syllabus_progress rating
      left join public.custom_syllabus_nodes own on own.id = rating.custom_syllabus_node_id and own.user_id = rating.user_id
        and own.user_subject_id = rating.user_subject_id and own.deleted_at is null
      left join public.syllabus_nodes shared on shared.id = rating.syllabus_node_id
      where rating.id = new.id and rating.deleted_at is null and rating.confidence_status is not null
        -- An outcome rather than a chapter.
        and 'learning_outcome' in (own.node_type, shared.node_type);
    elsif tg_argv[0] = 'paper' then
      select user_subject_id into work_subject from public.paper_attempts where id = new.id and deleted_at is null;
    else
      select user_subject_id into work_subject from public.calendar_events
      where id = new.id and deleted_at is null and completed_at is not null;
    end if;
    if not found then return null; end if;
    -- And it has to belong to something the student still studies. Only a task needs no subject.
    if work_subject is not null then
      perform from public.user_subjects
      where id = work_subject and user_id = new.user_id and deleted_at is null and not is_archived;
      if not found then return null; end if;
    end if;
    insert into public.activity_events (user_id, event_type, entity_type, entity_id, study_date)
    select new.user_id, 'study_day', tg_argv[0], new.id, today
    where not exists (select from public.activity_events
      where user_id = new.user_id and event_type = 'study_day' and study_date = today);
    if not found then return null; end if;
  exception when others then
    -- Motivation is optional. The student's work is saved in any case.
    raise warning 'Study day not recorded: % %', sqlstate, sqlerrm;
    perform set_config('study.day_failed', this_commit, true);
    -- The tables are there. So it can only have waited for the account itself, which somebody deletes. Achievements need that too.
    -- A second wait would double the time in which PostgreSQL can take the two for a deadlock and refuse the deletion.
    if sqlstate = '55P03' then
      raise warning 'Achievements not recorded, the account is locked';
      perform set_config('study.turn', this_commit || ' missed', true);
    end if;
    return null;
  end;
  if not in_turn then return null; end if;
  -- A block of its own, so the day stays if only this fails. The next day or summary makes up for it.
  begin
    set local lock_timeout = '500ms';
    insert into public.user_milestones (user_id, milestone_code, achieved_at)
    select new.user_id, code, least(at, now()) from private.reached_streaks(new.user_id) order by code
    on conflict (user_id, milestone_code) do nothing;
  exception when others then
    raise warning 'Achievements not recorded: % %', sqlstate, sqlerrm;
    -- One try for each change. What else it has reached goes to the same table and would only wait as long again.
    if sqlstate = '55P03' then perform set_config('study.recorded', this_commit, true); end if;
  end;
  return null;
end;
$$;

-- The conditions look at the change alone. What else has to be true can change until its turn comes.
drop trigger if exists progress_day_new on public.user_syllabus_progress;
create constraint trigger progress_day_new after insert on public.user_syllabus_progress
  deferrable initially deferred for each row when (new.confidence_status is not null)
  execute function private.record_study_day('rating');
drop trigger if exists progress_day_changed on public.user_syllabus_progress;
create constraint trigger progress_day_changed after update of confidence_status on public.user_syllabus_progress
  deferrable initially deferred for each row
  when (new.confidence_status is not null and new.confidence_status is distinct from old.confidence_status)
  execute function private.record_study_day('rating');
drop trigger if exists attempts_day on public.paper_attempts;
create constraint trigger attempts_day after insert on public.paper_attempts
  deferrable initially deferred for each row execute function private.record_study_day('paper');
drop trigger if exists events_day on public.calendar_events;
create constraint trigger events_day after update of completed_at on public.calendar_events
  deferrable initially deferred for each row when (old.completed_at is null and new.completed_at is not null)
  execute function private.record_study_day('task');

-- Records the other achievements when the turn of a change has come. What is new then was reached by this change, alone or as the
-- last of several. It doesn't read the study days, so the two can't fail because of each other.
create or replace function private.record_milestones()
returns trigger language plpgsql security definer set search_path = ''
-- For anything it might have to wait for besides the turn. Shorter than the second after which PostgreSQL looks for deadlocks.
set lock_timeout = '500ms'
as $$
declare
  owner_id uuid := (select auth.uid());
  this_commit text := statement_timestamp()::text;
begin
  -- Only the student's own changes, and once for all rows of a change.
  if new.user_id is distinct from owner_id or current_setting('study.recorded', true) = this_commit then return null; end if;
  perform set_config('study.recorded', this_commit, true);
  if not private.take_turn(owner_id) then return null; end if;
  begin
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
  -- In the same order as a change does it, streaks first, so two devices can't block each other.
  insert into public.user_milestones (user_id, milestone_code, achieved_at)
  select owner_id, code, at from (
    select 1 as part, * from private.reached_streaks(owner_id) union all select 2, * from private.reached_milestones(owner_id)
  ) reached order by part, code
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
  cross join lateral (
    select * from private.reached_streaks(student.user_id) union all select * from private.reached_milestones(student.user_id)
  ) reached
on conflict (user_id, milestone_code) do nothing;

revoke all on function private.study_date, private.take_turn, private.reached_milestones, private.reached_streaks, private.record_study_day,
  private.record_milestones, private.stamp_paper, private.study_summary, public.study_summary from public, anon, authenticated;
grant execute on function private.study_summary, public.study_summary to authenticated;

reset lock_timeout;
