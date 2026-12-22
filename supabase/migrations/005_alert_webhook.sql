-- =====================================================================
-- MIGRATION 005 — alerts INSERT webhook -> notify-owners edge function.
-- =====================================================================
-- WHAT IT DOES
--   Whenever a row is inserted into public.alerts (low stock / out of
--   stock), the database POSTs it to the notify-owners edge function with
--   the x-webhook-secret header. The function then pushes/emails/SMSes the
--   owners and managers who have notify_low_stock enabled.
--
-- WHY SQL AND NOT THE DASHBOARD
--   The dashboard's "Database Webhooks" UI creates exactly this kind of
--   trigger, but it is invisible to the repository. Creating it here keeps
--   the repo and the live project in sync.
--
-- BEFORE YOU RUN THIS
--   1. Deploy the function WITHOUT JWT verification (it authenticates with
--      the shared secret instead):
--        npx supabase functions deploy notify-owners --no-verify-jwt
--   2. Set its secrets (the WEBHOOK_SECRET must match step 3 below):
--        npx supabase secrets set WEBHOOK_SECRET=<long-random-string> \
--          VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=...
--   3. Replace BOTH placeholders in the two vault.create_secret calls:
--        <PROJECT_REF>     your Supabase project ref (the part before .supabase.co)
--        <WEBHOOK_SECRET>  the same value you set for the WEBHOOK_SECRET secret
--      NEVER commit a real secret. This file is only a template.
--
-- Run the WHOLE file once in Supabase Dashboard -> SQL Editor.
-- The values live in Supabase Vault, so the secret is not stored in the
-- trigger definition where any role able to read pg_proc could see it.
-- To rotate the secret later: update the vault secret AND the function
-- secret; nothing else needs to change.
-- =====================================================================

create extension if not exists pg_net;

-- Project-specific values, stored once in Vault (safe to re-run).
select vault.create_secret(
  'https://<PROJECT_REF>.supabase.co/functions/v1/notify-owners',
  'alert_webhook_url',
  'URL of the notify-owners edge function (alerts INSERT webhook)')
where not exists (select 1 from vault.secrets where name = 'alert_webhook_url');

select vault.create_secret(
  '<WEBHOOK_SECRET>',
  'alert_webhook_secret',
  'x-webhook-secret header value for the alerts INSERT webhook')
where not exists (select 1 from vault.secrets where name = 'alert_webhook_secret');

create or replace function public.notify_owners_webhook()
returns trigger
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
    -- Never block the alert insert just because delivery is misconfigured.
    raise warning 'notify_owners_webhook: alert_webhook_url/secret missing from vault';
    return new;
  end if;

  perform net.http_post(
    url     := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret),
    body    := jsonb_build_object(
                 'type', 'INSERT', 'table', 'alerts', 'schema', 'public', 'record', to_jsonb(new)),
    timeout_milliseconds := 5000
  );
  return new;
end $$;

-- Only the trigger may call this.
revoke execute on function public.notify_owners_webhook() from public, anon, authenticated;

drop trigger if exists alerts_notify_owners on public.alerts;
create trigger alerts_notify_owners
  after insert on public.alerts
  for each row execute function public.notify_owners_webhook();

-- Verify:
--   select tgname, tgenabled from pg_trigger
--    where tgrelid = 'public.alerts'::regclass and not tgisinternal;
