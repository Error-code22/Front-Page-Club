-- =====================================================================
-- MIGRATION 003 (TEMPLATE) — alert sweep cron for notify-owners.
-- =====================================================================
-- WHAT IT DOES
--   Every 5 minutes, calls the notify-owners edge function with
--   {"mode":"sweep"} using pg_cron + pg_net, so any alert whose delivery
--   previously failed (processed_at still NULL) is retried automatically.
--   In sweep mode, alerts older than 24h are marked processed without
--   sending, so retries cannot loop forever.
--
-- BEFORE YOU RUN THIS
--   1. Run migration 005 first: it installs pg_net and stores the function
--      URL + webhook secret in Supabase Vault (alert_webhook_url,
--      alert_webhook_secret). This migration reads them from there, so it
--      contains no project ref and no secret.
--   2. Deploy the function with --no-verify-jwt (see 005).
--
-- Run the WHOLE file once in Supabase Dashboard -> SQL Editor.
-- To stop the cron later:
--   select cron.unschedule('notify-owners-sweep');
-- =====================================================================

create extension if not exists pg_cron;

-- Reads the URL + secret from Vault at run time, so rotating the secret
-- needs no change here.
create or replace function public.alert_sweep_ping()
returns void
language plpgsql
security definer
set search_path = public, net
as $$
declare
  v_url    text;
  v_secret text;
begin
  select decrypted_secret into v_url
    from vault.decrypted_secrets where name = 'alert_webhook_url';
  select decrypted_secret into v_secret
    from vault.decrypted_secrets where name = 'alert_webhook_secret';

  if v_url is null or v_secret is null then
    raise warning 'alert_sweep_ping: alert_webhook_url/secret missing from vault';
    return;
  end if;

  perform net.http_post(
    url     := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret),
    body    := '{"mode":"sweep"}'::jsonb,
    timeout_milliseconds := 10000
  );
end $$;

revoke execute on function public.alert_sweep_ping() from public, anon, authenticated;

-- Replace the job if this migration is re-run.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'notify-owners-sweep') then
    perform cron.unschedule('notify-owners-sweep');
  end if;
end $$;

select cron.schedule(
  'notify-owners-sweep',
  '*/5 * * * *',
  'select public.alert_sweep_ping()'
);

-- Verify the job is scheduled:
--   select jobid, jobname, schedule, active from cron.job where jobname = 'notify-owners-sweep';
-- Check recent runs:
--   select status, return_message, start_time from cron.job_run_details
--   where jobid = (select jobid from cron.job where jobname = 'notify-owners-sweep')
--   order by start_time desc limit 10;
