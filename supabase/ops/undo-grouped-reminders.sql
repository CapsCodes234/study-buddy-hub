-- Brings back one alert per reminder, as in v1.2.0 and v1.2.1. Run it as one script in the project's SQL editor.
-- It replaces three functions and changes no record. The functions below are those of migration 20261222013206.
-- Afterwards, add a migration with the same functions, so that the repository and the database agree again.
begin;

do $guard$
begin
  if (select count(*) from pg_catalog.pg_proc where oid=to_regprocedure('public.claim_push_deliveries()')
      and position('carrier' in prosrc)>0)<>1 then
    raise exception 'Grouped reminders are not installed here. Nothing was changed.';
  end if;
end
$guard$;

create or replace function private.prepare_reminders(p_at timestamptz)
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

create or replace function public.claim_push_deliveries()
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

create or replace function public.finish_push_delivery(p_delivery uuid,p_lease uuid,p_result text)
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

commit;
