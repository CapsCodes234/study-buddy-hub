-- Run inside a reviewed transaction after provisioning Vault and the Edge function.
-- The operator must set local sbh.reminder_target to the verified project reference.
do $guard$
begin
  if coalesce(current_setting('sbh.reminder_target', true),'') not in
    ('study-buddy-hub-v1-qa', 'rrvtqzjzzbidkrezqxbr') then
    raise exception 'Specify the verified Study Buddy project';
  end if;
  if (select count(*) from vault.decrypted_secrets
      where name='sbh_dispatch_v1' and length(decrypted_secret)>=40) <> 1 then
    raise exception 'Provision the dispatch secret in Vault first';
  end if;
  if to_regprocedure('private.prepare_reminders(timestamptz)') is null
    or to_regprocedure('extensions.hmac(text,text,text)') is null then
    raise exception 'Apply the required schema and verify pgcrypto first';
  end if;
end
$guard$;

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function private.run_study_reminders(p_target text)
returns bigint language plpgsql security invoker set search_path=''
as $run$
declare
  endpoint text;
  dispatch_key text;
  stamp text;
  signature text;
begin
  endpoint := case p_target
    when 'study-buddy-hub-v1-qa' then 'http://kong:8000/functions/v1/study-reminders'
    when 'rrvtqzjzzbidkrezqxbr' then 'https://rrvtqzjzzbidkrezqxbr.supabase.co/functions/v1/study-reminders'
  end;
  if endpoint is null then raise exception 'Unknown reminder target'; end if;
  if private.prepare_reminders(now()) = 0 then return null; end if;
  select decrypted_secret into strict dispatch_key from vault.decrypted_secrets where name='sbh_dispatch_v1';
  stamp := floor(extract(epoch from clock_timestamp()))::bigint::text;
  -- pg_net's queue can be readable by roles with SQL access. Never enqueue the reusable key.
  signature := encode(extensions.hmac('sbh-dispatch-v1:'||stamp, dispatch_key, 'sha256'), 'hex');
  return net.http_post(
    url := endpoint,
    headers := jsonb_build_object('Content-Type','application/json','x-sbh-dispatch','v1:'||stamp||':'||signature),
    body := '{}'::jsonb,
    timeout_milliseconds := 45000
  );
end
$run$;
revoke all on function private.run_study_reminders(text) from public, anon, authenticated, service_role;

do $install$
declare
  job_sql text := format('select private.run_study_reminders(%L);', current_setting('sbh.reminder_target'));
  existing cron.job;
begin
  select * into existing from cron.job where jobname='sbh-study-reminders-v1';
  if found then
    if existing.command<>job_sql or existing.username<>current_user or existing.schedule<>'* * * * *'
      or existing.database<>current_database() or not existing.active
    then raise exception 'Review existing scheduler before changing it'; end if;
    return;
  end if;
  perform cron.schedule('sbh-study-reminders-v1','* * * * *',job_sql);
end
$install$;
