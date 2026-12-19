# Setup Guide — Front Page Club POS

**Audience:** Owner / IT person setting the system up from scratch  
**Prerequisites:** A Supabase project, Node.js 20+, Git, Supabase CLI (for Edge Functions)

---

## 1. Database (Supabase)

1. Create a project at [supabase.com](https://supabase.com) and note its project ref.
2. **SQL Editor** → paste all of `supabase/schema.sql` → **Run**. This creates the full database
   (tables, RLS, RPCs, views, triggers) and **already includes migration 002** (price-mismatch
   `payment_difference` + idempotent `close_shift` / `record_tab_payment`).
3. **Fresh projects: do not run `supabase/migrations/002_sync_safety.sql`.** It is only for projects
   created before sync-safety existed — same for `supabase/migrations/004_receipt_payment_difference.sql`
   (adds `payment_difference` to `get_receipt`). Older projects should run any unapplied files in
   `supabase/migrations/` (`002`, then `004`; `003` is the cron template in step 5).
4. Optional: `supabase/seed_demo.sql` (demo products/stock) and `supabase/storage.sql`
   (public `product-images` bucket for product image uploads).

---

## 2. Owner Account & Sign-ups

1. **Authentication → Users → Add user**: create your owner account (email + password). The first
   user automatically becomes `owner`; later users default to `cashier`.
2. **Authentication → Sign In / Providers**: turn **OFF** "Allow new users to sign up". Staff
   accounts are created only by the owner from the Staff screen (via the `create-staff` function).

---

## 3. App `.env`

```powershell
git clone https://github.com/Error-code22/Front-Page-Club.git Front-Page-Club
cd Front-Page-Club
npm install
Copy-Item .env.example .env
```

From **Project Settings → API**, fill in `.env`:

```
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon / publishable key>
VITE_APP_NAME=Front Page Club
VITE_VAPID_PUBLIC_KEY=<optional; public key from `npx web-push generate-vapid-keys`>
```

> **Never** commit `.env` (it is gitignored). The `service_role` key must never go in `.env`, the app
> bundle or git — it belongs only in Edge Function secrets.

---

## 4. Deploy Edge Functions & Webhook

1. Generate push keys if you want notifications: `npx web-push generate-vapid-keys`. Put the public
   key in `.env` as `VITE_VAPID_PUBLIC_KEY`.
2. Link and set secrets (replace placeholders; never commit real values):

```powershell
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase secrets set WEBHOOK_SECRET=<long-random-string> VAPID_PUBLIC_KEY=<public> VAPID_PRIVATE_KEY=<private> VAPID_SUBJECT=mailto:owner@example.com
# Optional extras: RESEND_API_KEY + NOTIFY_FROM_EMAIL (email), AT_USERNAME + AT_API_KEY (+ AT_SENDER_ID) (SMS), APP_URL
```

3. Deploy both functions:

```powershell
npx supabase functions deploy notify-owners --no-verify-jwt
npx supabase functions deploy create-staff
```

4. **Database → Webhooks → Create**: table `public.alerts`, event **Insert**, type
   **Supabase Edge Function** → `notify-owners`, HTTP header
   `x-webhook-secret: <the same WEBHOOK_SECRET>`.

Full secret reference: `supabase/functions/README.md`.

---

## 5. Alert Sweep Cron (migration 003 template)

`notify-owners` sends low-stock alerts on webhook. Calling it with `{"mode":"sweep"}` retries alerts
still having `processed_at IS NULL`; alerts older than 24h are marked processed without sending.

1. Enable `pg_cron` and `pg_net` in **Database → Extensions**.
2. Open `supabase/migrations/003_alert_sweep_cron.sql`, replace `<PROJECT_REF>` and
   `<WEBHOOK_SECRET>`, and run the whole file in the **SQL Editor**. It calls the function with
   `{"mode":"sweep"}` every 5 minutes. This file is only a template — never commit a filled-in copy.
3. Verify:

```sql
select jobid, jobname, schedule, active from cron.job where jobname = 'notify-owners-sweep';
```

---

## 6. Run & First-Time Checklist

```powershell
npm run dev
```

Open **http://localhost:5173** and log in as the owner:

- [ ] **Settings → Club**: club name, receipt footer, low-stock threshold
- [ ] **Stock → Opening stock**: import your product CSV (or add products manually)
- [ ] **Shifts → Open shift** with the opening float, then make a test sale on **Sell**
- [ ] Install the PWA (Chrome install button, or iOS Safari → Share → Add to Home Screen)
- [ ] **Settings → Device**: enable notifications on the tablet
- [ ] Production hosting: see `docs/DEPLOY.md`
