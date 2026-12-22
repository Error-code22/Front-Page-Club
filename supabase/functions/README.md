# Supabase Edge Functions — Front Page Club POS

Deno/TypeScript functions in `supabase/functions/`. They are deployed separately
from the Vite app and are **not** part of `npm run typecheck` / `npm run lint`
(they are excluded in the root configs).

| Function | Purpose | Auth |
|---|---|---|
| `notify-owners` | Sends low-stock / out-of-stock alerts to active owners and managers via Web Push, email and SMS. Called by a Database Webhook on `alerts` INSERT, or manually with `{ "mode": "sweep" }`. | `x-webhook-secret` header must equal `WEBHOOK_SECRET`. No user JWT. |
| `create-staff` | Owner-only staff creation: makes a confirmed auth user and sets the profile role/phone/name. | Caller JWT is verified in the function (`requireOwner`): active owner only. |

Shared modules:

- `_shared/cors.ts` — `corsHeaders`, `jsonResponse(body, status)`, `handleOptions(req)`.
- `_shared/supabase.ts` — `createAdminClient()` (service role), `createUserClient(authHeader)` (anon key + caller JWT).
- `_shared/auth.ts` — `requireOwner(req, admin)` → `{ ok: true, userId }` or `{ ok: false, response }` (401/403).
- `notify-owners/phone.ts` — `normaliseKenyanPhone(raw)` → `+2547XXXXXXXX` / `+2541XXXXXXXX` or `null`.
- `notify-owners/channels.ts` — Web Push / Resend email / Africa's Talking SMS senders (each skipped when its env vars are absent).
- `mpesa/README.md` — design stub for future Daraja STK Push. No code.

## Environment / secrets

Always injected by the Edge Runtime (do not set these yourself):

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

Set with `supabase secrets set` (never commit real values):

| Secret | Used by | Required? |
|---|---|---|
| `WEBHOOK_SECRET` | `notify-owners` | **Yes** — random string shared with the Database Webhook header |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | `notify-owners` Web Push | Optional — skipped if any is missing |
| `RESEND_API_KEY`, `NOTIFY_FROM_EMAIL` | `notify-owners` email | Optional — both needed to send email |
| `AT_USERNAME`, `AT_API_KEY` | `notify-owners` SMS | Optional — both needed to send SMS |
| `AT_SENDER_ID` | `notify-owners` SMS sender | Optional |
| `APP_URL` | `notify-owners` email link | Optional |

Notes:

- `VAPID_PUBLIC_KEY` must be the same key as the web app's `VITE_VAPID_PUBLIC_KEY`.
  Generate a pair with `npx web-push generate-vapid-keys`.
- `VAPID_SUBJECT` is a contact URI, e.g. `mailto:owner@example.com`.
- Africa's Talking sandbox uses a different host; this function targets the
  production endpoint `https://api.africastalking.com/version1/messaging`.
- Secrets are only read through `Deno.env`; nothing logs key values.

Example (replace values):

```
supabase secrets set WEBHOOK_SECRET=<random-string> VAPID_PUBLIC_KEY=<public> VAPID_PRIVATE_KEY=<private> VAPID_SUBJECT=mailto:owner@example.com RESEND_API_KEY=<key> NOTIFY_FROM_EMAIL="Front Page Club <alerts@yourdomain>" AT_USERNAME=<username> AT_API_KEY=<key> AT_SENDER_ID=<sender> APP_URL=https://your-app.example.com
```

## Deploy

`notify-owners` is called by a Database Webhook, which sends `x-webhook-secret`
instead of a user JWT — so JWT verification must be disabled at the gateway
(the function still rejects a wrong/missing secret with 401):

```
supabase functions deploy notify-owners --no-verify-jwt
```

`create-staff` is called by the app with the owner's JWT, so keep the gateway's
JWT verification on; the function also verifies the caller is an active owner:

```
supabase functions deploy create-staff
```

Deploy both at once (only valid when their JWT settings are already correct):

```
supabase functions deploy notify-owners create-staff
```

## Database Webhook setup

Preferred: run `supabase/migrations/005_alert_webhook.sql` (replace `<PROJECT_REF>` and
`<WEBHOOK_SECRET>`). It installs `pg_net`, stores the URL and secret in Supabase Vault, and creates
an `alerts` INSERT trigger that POSTs to this function. Because the values live in Vault, rotating
`WEBHOOK_SECRET` only needs the function secret and the vault secret updated.

Dashboard alternative: **Database** → **Webhooks** → **Create a new hook**:

- Table: `public.alerts`; Events: **Insert**
- Type: **Supabase Edge Function** → function `notify-owners`
- HTTP header: `x-webhook-secret: <same value as WEBHOOK_SECRET>`

Either way the function must be deployed with `--no-verify-jwt`; otherwise the gateway rejects the
database's POST for having no `Authorization` header and the function never runs.

The webhook body is the standard `{ type: 'INSERT', table: 'alerts', record: { ... } }`
payload. `notify-owners` verifies `type === 'INSERT'` and `table === 'alerts'`
before processing `record.id`.

## Manual sweep

Process every alert with `processed_at is null` (oldest first, up to 100 per call):

```
curl -X POST "https://<project-ref>.supabase.co/functions/v1/notify-owners" -H "Content-Type: application/json" -H "x-webhook-secret: <WEBHOOK_SECRET>" -d "{\"mode\":\"sweep\"}"
```

Responses: `200 {"ok":true,"processed":N}`; `401` bad/missing secret; `400`
invalid JSON or unsupported payload; `405` non-POST. Alerts already processed are
skipped, so repeated sweeps are safe. `processed_at` is set even when a channel
partially fails; failures are logged as channel + status/alert id only.

## Local development

```
supabase functions serve notify-owners --no-verify-jwt --env-file supabase/functions/.env.local
supabase functions serve create-staff --env-file supabase/functions/.env.local
```

Put local values in `supabase/functions/.env.local` (git-ignored; never commit).
If Deno is installed, type-check the functions with:

```
deno check supabase/functions/notify-owners/index.ts supabase/functions/create-staff/index.ts
```
