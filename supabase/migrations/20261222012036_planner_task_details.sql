-- Optional planner attributes. v1.1 reads existing fields and its CAS RPC remains valid.
-- Tasks are calendar_events with source_entity_type 'task' or 'assignment'.
alter table public.calendar_events
  add column priority smallint not null default 1 check (priority between 0 and 2),
  add column completed_at timestamptz,
  add column reminder_enabled boolean not null default true,
  add column reminder_minutes smallint check (reminder_minutes between 0 and 10080),
  add column custom_syllabus_node_id uuid,
  add constraint planner_outcome_has_subject check (custom_syllabus_node_id is null or user_subject_id is not null),
  add constraint planner_outcome_owner_fk foreign key (custom_syllabus_node_id, user_subject_id, user_id)
    references public.custom_syllabus_nodes (id, user_subject_id, user_id)
    on delete set null (custom_syllabus_node_id);

create index calendar_events_outcome_owner_idx
  on public.calendar_events (custom_syllabus_node_id, user_subject_id, user_id)
  where custom_syllabus_node_id is not null;
create index calendar_events_open_start_idx
  on public.calendar_events (user_id, start_at)
  where deleted_at is null and completed_at is null;

-- Existing ownership and version triggers still validate and version every mutation.
-- Private implementation, exposed through a pre-bound invoker wrapper only.
create function private.save_planner_event(
  p_id uuid, p_version bigint, p_title text, p_notes text, p_start timestamptz, p_end timestamptz,
  p_all_day boolean, p_timezone text, p_priority smallint, p_reminder boolean,
  p_minutes smallint, p_subject uuid, p_outcome uuid
)
returns public.calendar_events
language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := (select auth.uid());
  saved public.calendar_events;
begin
  if owner_id is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if char_length(p_title) > 180 or char_length(p_notes) > 4000 or
     not exists (select from pg_catalog.pg_timezone_names where name = p_timezone)
  then raise exception 'Invalid event details' using errcode = '23514'; end if;
  if p_subject is not null and not exists (
    select from public.user_subjects where user_id = owner_id and id = p_subject
      and not is_archived and deleted_at is null
  ) then raise exception 'Subject unavailable' using errcode = '23503'; end if;
  update public.calendar_events
    set title = btrim(p_title), description = p_notes, start_at = p_start, end_at = p_end,
        is_all_day = p_all_day, timezone = p_timezone, priority = p_priority, reminder_enabled = p_reminder,
        reminder_minutes = p_minutes, user_subject_id = p_subject, custom_syllabus_node_id = p_outcome
  where id = p_id and user_id = owner_id and version = p_version and deleted_at is null
    and source_entity_type is distinct from 'paper_plan'
  returning * into saved;
  if not found then raise exception 'Event unavailable or changed' using errcode = '40001'; end if;
  return saved;
end;
$$;

create function public.save_planner_event(
  p_id uuid, p_version bigint, p_title text, p_notes text, p_start timestamptz, p_end timestamptz,
  p_all_day boolean, p_timezone text, p_priority smallint, p_reminder boolean,
  p_minutes smallint, p_subject uuid, p_outcome uuid
)
returns public.calendar_events
language sql security invoker set search_path = ''
return private.save_planner_event(p_id, p_version, p_title, p_notes, p_start, p_end, p_all_day, p_timezone,
  p_priority, p_reminder, p_minutes, p_subject, p_outcome);

create function private.set_planner_completion(p_id uuid, p_version bigint, p_done boolean)
returns public.calendar_events
language plpgsql security definer set search_path = ''
as $$
declare
  saved public.calendar_events;
begin
  update public.calendar_events
    set completed_at = case when p_done then now() else null end
  where id = p_id and user_id = (select auth.uid()) and version = p_version and deleted_at is null
    and source_entity_type is distinct from 'paper_plan'
    and (event_type = 'study' or source_entity_type in ('task','assignment'))
    and p_done is not null
  returning * into saved;
  if not found then raise exception 'Task unavailable or changed' using errcode = '40001'; end if;
  return saved;
end;
$$;

create function public.set_planner_completion(p_id uuid, p_version bigint, p_done boolean)
returns public.calendar_events
language sql security invoker set search_path = ''
return private.set_planner_completion(p_id, p_version, p_done);

revoke all on function private.save_planner_event, public.save_planner_event,
  private.set_planner_completion, public.set_planner_completion from public, anon, authenticated;
grant execute on function private.save_planner_event, public.save_planner_event,
  private.set_planner_completion, public.set_planner_completion to authenticated;
