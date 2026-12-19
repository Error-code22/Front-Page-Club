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
--   1. Deploy the function:  supabase functions deploy notify-owners
--   2. Set its secrets:      supabase secrets set WEBHOOK_SECRET=... \
--                              VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=...
--   3. Enable the extensions in the Supabase dashboard:
--        Database -> Extensions -> enable "pg_cron" and "pg_net"
--   4. Replace BOTH placeholders below:
--        <PROJECT_REF>     your Supabase project ref (the part before .supabase.co)
--        <WEBHOOK_SECRET>  the same value you set for the WEBHOOK_SECRET secret
--      NEVER commit a real secret. This file is only a template.
--
-- Run the WHOLE file once in Supabase Dashboard -> SQL Editor.
-- To stop the cron later:
--   select cron.unschedule('notify-owners-sweep');
-- =====================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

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
  $$
  select net.http_post(
    url := 'https://<PROJECT_REF>.supabase.co/functions/v1/notify-owners',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', '<WEBHOOK_SECRET>'
    ),
    body := '{"mode":"sweep"}'::jsonb,
    timeout_milliseconds := 10000
  ) as request_id;
  $$
);

-- Verify the job is scheduled:
--   select jobid, jobname, schedule, active from cron.job where jobname = 'notify-owners-sweep';
-- Check recent runs:
--   select status, return_message, start_time from cron.job_run_details
--   where jobid = (select jobid from cron.job where jobname = 'notify-owners-sweep')
--   order by start_time desc limit 10;
