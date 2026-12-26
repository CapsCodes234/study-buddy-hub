-- One alert covers every reminder that is waiting for a device. Before, each reminder needed an alert of its own,
-- with a pause in between, so the fifth reminder due in the same minute could expire unsent.
-- Only three function bodies change. Tables, signatures, rights and the Edge function stay as they are.
-- supabase/ops/undo-grouped-reminders.sql brings the previous behaviour back.

-- New here: a reminder doesn't expire while an alert is in flight for it. Otherwise the result of that alert
-- would be refused, and the reminders it covers would be sent again. A row that another session is changing
-- waits for the next run, so this can't block a result that is being saved.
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
    from (
      select w.id from private.notification_deliveries w join public.notifications n on n.id=w.notification_id
      where w.status='pending' and w.channel='push' and n.dedupe_key like 'study/%'
        and (w.lease_until is null or w.lease_until<=p_at) and (n.expires_at<=p_at or w.attempt_count>=3)
      for update of w skip locked
    ) late where x.id=late.id;

  select count(*) into ready from (
    select 1 from private.notification_deliveries x
    where x.channel='push' and x.push_device_id is not null and x.status='pending'
      and x.next_attempt_at<=p_at and (x.lease_until is null or x.lease_until<=p_at) and x.attempt_count<3
    limit 20
  ) t;
  return ready;
end;
$$;

-- Returns one row per device. The oldest reminder that is ready carries the alert and uses up one attempt.
-- Every other reminder still due for that device shares its lease, also one that waits after a failed attempt.
-- What becomes due later isn't part of the lease and gets the next alert.
-- As before, live state is read again at this moment, so completed, moved, archived and opted-out items drop out.
create or replace function public.claim_push_deliveries()
returns table(delivery_id uuid, lease uuid, device uuid, encrypted_token text, seconds_left int)
language plpgsql security invoker set search_path = ''
as $$
declare tick timestamptz := now();
begin
  if not pg_try_advisory_xact_lock(720261224) then return; end if;
  return query
  with current_due as materialized (select * from private.due_reminders(tick)),
  waiting as materialized (
    select x.id,x.push_device_id,x.next_attempt_at,n.expires_at
    from private.notification_deliveries x
    join public.notifications n on n.id=x.notification_id
    join private.push_devices d on d.id=x.push_device_id and d.user_id=x.user_id and d.is_active
    join current_due c on c.owner_id=x.user_id and c.identity_key=n.dedupe_key
    where x.status='pending' and x.channel='push' and x.attempt_count<3 and n.expires_at>tick
      and (x.lease_until is null or x.lease_until<=tick)
      and not exists (
        select from private.notification_deliveries recent where recent.push_device_id=x.push_device_id
          and (recent.sent_at>tick-interval '2 minutes' or recent.lease_until>tick))
  ), ready as (
    -- Delivery IDs are random. They decide between devices that have waited equally long, so that none is always last.
    select w.push_device_id,min(w.next_attempt_at) as since,min(w.id::text) as pick from waiting w
    where w.next_attempt_at<=tick group by w.push_device_id
  ), devices as materialized (
    -- The device is always locked before its deliveries, here and when a result is saved.
    select d.id,d.token from private.push_devices d join ready r on r.push_device_id=d.id
    where d.is_active order by r.since,r.pick limit 20 for no key update of d skip locked
  ), held as materialized (
    select x.id,x.push_device_id,x.created_at,x.next_attempt_at,w.expires_at
    from private.notification_deliveries x join waiting w on w.id=x.id join devices d on d.id=x.push_device_id
    where x.status='pending' and (x.lease_until is null or x.lease_until<=tick)
    for update of x skip locked
  ), alerts as materialized (
    select h.push_device_id,gen_random_uuid() as lease_id,max(h.expires_at) as last_expiry,
      (array_agg(h.id order by h.created_at,h.id) filter (where h.next_attempt_at<=tick))[1] as carrier
    from held h group by h.push_device_id
  ), claimed as (
    update private.notification_deliveries x
    set lease_id=a.lease_id,lease_until=tick+interval '90 seconds',
      attempt_count=x.attempt_count+(x.id=a.carrier)::int
    from held h join alerts a on a.push_device_id=h.push_device_id
    where x.id=h.id and a.carrier is not null
    returning x.id
  )
  select a.carrier,a.lease_id,d.id,d.token,
    greatest(1,least(120,floor(extract(epoch from a.last_expiry-tick))::int))
  from alerts a join claimed c on c.id=a.carrier join devices d on d.id=a.push_device_id;
end;
$$;

-- The reminder that carried the alert is handled as before. The others change only when the push service
-- accepted the alert. After any other result they are released as they were, without losing an attempt.
create or replace function public.finish_push_delivery(p_delivery uuid,p_lease uuid,p_result text)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare item private.notification_deliveries;
begin
  if p_result is null or p_result not in ('accepted','expired','retry','rejected') then
    raise exception 'Invalid status' using errcode='22023';
  end if;
  perform from private.push_devices d where d.id=(
    select x.push_device_id from private.notification_deliveries x where x.id=p_delivery and x.lease_id=p_lease
  ) for no key update;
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
  update private.notification_deliveries
    set status=case when p_result='accepted' then 'sent' else status end,
    sent_at=item.sent_at,
    last_error_code=case when p_result='accepted' then null else last_error_code end,
    next_attempt_at=case when p_result='accepted' then null else next_attempt_at end,
    lease_id=null, lease_until=null
    where push_device_id=item.push_device_id and lease_id=p_lease and status='pending' and channel='push';
  if p_result='expired' then
    perform public.manage_push_device('revoke',item.user_id,item.push_device_id);
  end if;
  return true;
end;
$$;
