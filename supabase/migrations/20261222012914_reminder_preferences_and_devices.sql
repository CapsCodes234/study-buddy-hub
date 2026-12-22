-- Retain the existing owner-scoped preference and private delivery tables.
-- Master permission stays off. No cron job, extension or secret is installed here.
alter table public.notification_preferences
  add column study_reminders boolean not null default true,
  add column deadline_reminders boolean not null default true,
  add column exam_reminders boolean not null default true,
  add column task_reminders boolean not null default true,
  add column daily_summary boolean not null default false,
  add column overdue_digest boolean not null default false,
  add column lead_minutes smallint not null default 15 check (lead_minutes between 0 and 10080),
  add column reminder_timezone text not null default 'UTC' check (char_length(reminder_timezone) between 1 and 64),
  add column last_push_test timestamptz,
  add column registration_start timestamptz,
  add column registration_count smallint not null default 0;

create function private.validate_reminder_preferences()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if not exists (select from pg_catalog.pg_timezone_names where name = new.reminder_timezone)
    or (new.quiet_hours_start is null) <> (new.quiet_hours_end is null)
    or new.quiet_hours_start = new.quiet_hours_end
  then raise exception 'Invalid time zone or quiet hours' using errcode = '23514'; end if;
  return new;
end;
$$;
revoke all on function private.validate_reminder_preferences from public, anon, authenticated;
create trigger validate_reminder_preferences
  before insert or update of reminder_timezone, quiet_hours_start, quiet_hours_end
  on public.notification_preferences for each row execute function private.validate_reminder_preferences();
grant update (study_reminders, deadline_reminders, exam_reminders, task_reminders,
  daily_summary, overdue_digest, lead_minutes, reminder_timezone)
  on public.notification_preferences to authenticated;

alter table private.push_devices add constraint push_device_owner unique (id, user_id);
create index push_devices_active_owner_idx on private.push_devices(user_id) where is_active;
alter table private.notification_deliveries
  add column push_device_id uuid,
  add column lease_id uuid,
  add column lease_until timestamptz,
  add constraint delivery_device_owner_fk foreign key (push_device_id,user_id)
    references private.push_devices(id,user_id) on delete set null (push_device_id);
create unique index delivery_push_once on private.notification_deliveries(notification_id,push_device_id)
  where push_device_id is not null;
create index delivery_push_device_idx on private.notification_deliveries(push_device_id,user_id)
  where push_device_id is not null;

-- Only the authenticated Edge handler can supply a verified owner. The token
-- contains an encrypted subscription, never a raw endpoint or key.
create function public.manage_push_device(p_action text, p_owner uuid, p_device uuid default null,
  p_hash text default null, p_token text default null, p_label text default null)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  device private.push_devices;
  result jsonb;
begin
  if p_owner is null then raise exception 'No account' using errcode='42501'; end if;
  if p_action = 'register' then
    if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_token is null or char_length(p_token) not between 60 and 8192
      or p_label is null or char_length(btrim(p_label)) not between 1 and 48
    then raise exception 'Invalid subscription' using errcode='22023'; end if;
    update public.notification_preferences
      set registration_count = case when registration_start > now()-interval '1 hour' then registration_count+1 else 1 end,
          registration_start = case when registration_start > now()-interval '1 hour' then registration_start else now() end
      where user_id = p_owner and (registration_start is null or registration_start <= now()-interval '1 hour' or registration_count < 20);
    if not found then raise exception 'Registration limited' using errcode='P0001'; end if;
    if (select count(*) from private.push_devices where user_id=p_owner and is_active and token_hash<>p_hash) >= 8
    then raise exception 'Device limit' using errcode='P0001'; end if;
    insert into private.push_devices (user_id,token,token_hash,device_label,platform)
    values (p_owner,p_token,p_hash,btrim(p_label),'web')
    on conflict (token_hash) do update
      set token=excluded.token, device_label=excluded.device_label, last_seen_at=now(), is_active=true, revoked_at=null
      where private.push_devices.user_id=excluded.user_id and private.push_devices.is_active
    returning * into device;
    if not found then raise exception 'Refresh subscription' using errcode='23505'; end if;
    return jsonb_build_object('id',device.id);
  elsif p_action = 'list' then
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',device_label,'seen',last_seen_at) order by last_seen_at desc),'[]')
      into result from private.push_devices where user_id=p_owner and is_active;
    return result;
  elsif p_action = 'revoke' then
    update private.push_devices set is_active=false, token='', revoked_at=now()
      where user_id=p_owner and id=p_device and is_active;
    update private.notification_deliveries set status='skipped',lease_id=null,lease_until=null,last_error_code='revoked'
      where user_id=p_owner and push_device_id=p_device and status='pending';
    return '{}'::jsonb;
  elsif p_action = 'test' then
    update public.notification_preferences set last_push_test=now()
      where user_id=p_owner and push_enabled and (last_push_test is null or last_push_test < now()-interval '1 minute');
    if not found then raise exception 'Test unavailable' using errcode='P0001'; end if;
    select * into device from private.push_devices where user_id=p_owner and id=p_device and is_active;
    if not found then raise exception 'No active device' using errcode='22023'; end if;
    return jsonb_build_object('id',device.id,'token',device.token);
  end if;
  raise exception 'Unknown operation' using errcode='22023';
end;
$$;
revoke all on function public.manage_push_device from public, anon, authenticated;
grant execute on function public.manage_push_device to service_role;
