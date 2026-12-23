-- Compute reminders from live academic rows. There is no stale copy of a plan.
-- The scheduler is activated separately only after endpoint and quota verification.
create function private.reminder_allowed(p_local time, p_start time, p_end time)
returns boolean language sql immutable security invoker set search_path = ''
return case
  when p_start is null or p_end is null then true
  when p_start < p_end then p_local < p_start or p_local >= p_end
  else p_local >= p_end and p_local < p_start
end;

create function private.due_reminders(p_at timestamptz)
returns table(owner_id uuid, category text, identity_key text, due_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
with prefs as materialized (
  select p.*, (p_at at time zone p.reminder_timezone)::date as local_day
  from public.notification_preferences p
  where p.push_enabled and exists (
    select from private.push_devices d where d.user_id=p.user_id and d.is_active
  )
), events as (
  select e.user_id, e.id, e.start_at, e.source_entity_type, e.event_type, e.reminder_minutes,
    case when e.source_entity_type='task' then 'task'
         when e.event_type='deadline' or e.source_entity_type='assignment' then 'deadline'
         when e.event_type='exam' then 'exam'
         when e.event_type='study' then 'study' else 'task' end as kind,
    case when e.is_all_day then
      (((e.start_at at time zone 'UTC')::date + time '09:00') at time zone p.reminder_timezone)
      else e.start_at end as target
  from public.calendar_events e join prefs p on p.user_id=e.user_id
  where e.deleted_at is null and e.completed_at is null and e.reminder_enabled
    and (e.user_subject_id is null or exists (
      select from public.user_subjects s where s.id=e.user_subject_id and s.user_id=e.user_id
        and not s.is_archived and s.deleted_at is null))
    and (e.custom_syllabus_node_id is null or exists (
      select from public.custom_syllabus_nodes n where n.id=e.custom_syllabus_node_id
        and n.user_id=e.user_id and n.deleted_at is null))
), dates as (
  select d.user_id, d.id, d.due_at,
    (((d.due_at at time zone 'UTC')::date + time '09:00') at time zone p.reminder_timezone) as target
  from public.chapter_deadlines d join prefs p on p.user_id=d.user_id
  join public.user_subjects s on s.id=d.user_subject_id and s.user_id=d.user_id
  where d.status='planned' and d.deleted_at is null and d.reminder_enabled
    and not s.is_archived and s.deleted_at is null and (d.custom_syllabus_node_id is null or exists (
      select from public.custom_syllabus_nodes n where n.id=d.custom_syllabus_node_id and n.user_id=d.user_id and n.deleted_at is null))
), candidates as (
  select e.user_id, e.kind,
    'event/'||e.id::text||'/'||extract(epoch from e.start_at)::text as dedupe,
    e.target - make_interval(mins => coalesce(e.reminder_minutes,p.lead_minutes)) as due
  from events e join prefs p on p.user_id=e.user_id
  where case e.kind when 'study' then p.study_reminders when 'task' then p.task_reminders
    when 'deadline' then p.deadline_reminders when 'exam' then p.exam_reminders end
  union all
  select d.user_id,'deadline','chapter/'||d.id::text||'/'||extract(epoch from d.due_at)::text,
    d.target - make_interval(mins => p.lead_minutes)
  from dates d join prefs p on p.user_id=d.user_id where p.deadline_reminders
  union all
  select p.user_id,'summary','summary/'||p.local_day::text,
    (p.local_day + time '08:00') at time zone p.reminder_timezone
  from prefs p where p.daily_summary and (
    exists(select from events e where e.user_id=p.user_id and (e.target at time zone p.reminder_timezone)::date=p.local_day)
    or exists(select from dates d where d.user_id=p.user_id and (d.target at time zone p.reminder_timezone)::date=p.local_day))
  union all
  select p.user_id,'overdue','overdue/'||p.local_day::text,
    (p.local_day + time '17:00') at time zone p.reminder_timezone
  from prefs p where p.overdue_digest and (
    exists(select from events e where e.user_id=p.user_id
      and (e.source_entity_type in ('task','assignment') or (e.event_type='study' and e.source_entity_type is distinct from 'paper_plan'))
      and (e.target at time zone p.reminder_timezone)::date<p.local_day)
    or exists(select from dates d where d.user_id=p.user_id and (d.target at time zone p.reminder_timezone)::date<p.local_day))
)
select c.user_id,c.kind,'study/'||encode(sha256(convert_to(c.dedupe,'UTF8')),'hex'),c.due
from candidates c join prefs p on p.user_id=c.user_id
where c.due<=p_at and c.due>p_at-interval '10 minutes'
  and private.reminder_allowed((c.due at time zone p.reminder_timezone)::time,p.quiet_hours_start,p.quiet_hours_end)
  and private.reminder_allowed((p_at at time zone p.reminder_timezone)::time,p.quiet_hours_start,p.quiet_hours_end)
$$;

-- Only create delivery rows for the devices active when a reminder first becomes due.
create function private.prepare_reminders(p_at timestamptz)
returns integer language plpgsql security invoker set search_path = ''
as $$
declare ready integer;
begin
  if not pg_try_advisory_xact_lock(720261223) then return 0; end if;

  with due as materialized (select * from private.due_reminders(p_at)),
  added as (
    insert into public.notifications(user_id,category,title,body,dedupe_key,expires_at)
    select owner_id,category,'Study Buddy Hub','Check your planner.',identity_key,due_at+interval '10 minutes'
    from due order by due_at
    on conflict (user_id,dedupe_key) where dedupe_key is not null do nothing
    returning id,user_id
  )
  insert into private.notification_deliveries(notification_id,user_id,channel,push_device_id,next_attempt_at)
    select a.id,a.user_id,'push',d.id,p_at from added a join private.push_devices d on d.user_id=a.user_id
    where d.is_active;

  update private.notification_deliveries x
    set status='skipped',last_error_code='expired',lease_id=null,lease_until=null
    from public.notifications n
    where n.id=x.notification_id and x.status='pending' and x.channel='push'
      and n.dedupe_key like 'study/%' and (n.expires_at<=p_at or
        (x.attempt_count>=3 and x.lease_until<=p_at));

  select count(*) into ready from (
    select 1 from private.notification_deliveries x
    where x.channel='push' and x.push_device_id is not null and x.status='pending'
      and x.next_attempt_at<=p_at and (x.lease_until is null or x.lease_until<=p_at) and x.attempt_count<3
    limit 20
  ) t;
  return ready;
end;
$$;

-- A lease belongs to one worker. Re-read live state at claim time to suppress
-- removed, rescheduled, completed, archived and opted-out items and devices.
create function public.claim_push_deliveries()
returns table(delivery_id uuid, lease uuid, device uuid, encrypted_token text, seconds_left int)
language plpgsql security invoker set search_path = ''
as $$
declare tick timestamptz := now();
begin
  if not pg_try_advisory_xact_lock(720261224) then return; end if;
  return query
  with current_due as materialized (select * from private.due_reminders(tick)),
  available as (
    select x.id, row_number() over (partition by x.push_device_id order by x.created_at,x.id) as position
    from private.notification_deliveries x
    join public.notifications n on n.id=x.notification_id
    join private.push_devices d on d.id=x.push_device_id and d.user_id=x.user_id and d.is_active
    join current_due c on c.owner_id=x.user_id and c.identity_key=n.dedupe_key
    where x.status='pending' and x.channel='push' and x.attempt_count<3 and n.expires_at>tick
      and x.next_attempt_at<=tick and (x.lease_until is null or x.lease_until<=tick)
      and not exists (
        select from private.notification_deliveries recent where recent.push_device_id=x.push_device_id
          and (recent.sent_at>tick-interval '2 minutes' or recent.lease_until>tick))
  ), locked as (
    select x.id from private.notification_deliveries x join available a on a.id=x.id
    where a.position=1 order by x.next_attempt_at,x.id limit 20 for update of x skip locked
  ), claimed as (
    update private.notification_deliveries x
    set lease_id=gen_random_uuid(),lease_until=tick+interval '90 seconds',attempt_count=attempt_count+1
    from locked l where x.id=l.id and x.status='pending'
    returning x.id,x.lease_id,x.push_device_id,x.notification_id
  )
  select c.id,c.lease_id,d.id,d.token,
    greatest(1,least(120,floor(extract(epoch from n.expires_at-tick))::int))
  from claimed c join private.push_devices d on d.id=c.push_device_id
    join public.notifications n on n.id=c.notification_id;
end;
$$;

create function public.finish_push_delivery(p_delivery uuid,p_lease uuid,p_result text)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare item private.notification_deliveries;
begin
  if p_result is null or p_result not in ('accepted','expired','retry','rejected') then
    raise exception 'Invalid status' using errcode='22023';
  end if;
  update private.notification_deliveries
    set status=case when p_result='accepted' then 'sent'
      when p_result='retry' and attempt_count<3 then 'pending' else 'failed' end,
    sent_at=case when p_result='accepted' then now() else null end,
    last_error_code=case when p_result='accepted' then null else p_result end,
    next_attempt_at=case when p_result='retry' and attempt_count<3
      then now()+make_interval(mins=>attempt_count) else null end,
    lease_id=null, lease_until=null
    where id=p_delivery and lease_id=p_lease and status='pending' and channel='push'
    returning * into item;
  if not found then return false; end if;
  if p_result='expired' then
    perform public.manage_push_device('revoke',item.user_id,item.push_device_id);
  end if;
  return true;
end;
$$;

revoke all on function private.reminder_allowed, private.due_reminders, private.prepare_reminders,
  public.claim_push_deliveries, public.finish_push_delivery from public, anon, authenticated;
grant execute on function private.reminder_allowed, private.due_reminders,
  public.claim_push_deliveries, public.finish_push_delivery to service_role;
