# Club POS — starter kit

What's in here:

```
club-pos-kit/
├─ PROMPT.md                  master prompt for opencode (orchestrator + subagents)
├─ README.md                  this file
└─ supabase/
   ├─ schema.sql              the whole database (tables, security, functions, reports)
   └─ seed_demo.sql           OPTIONAL fake drinks/stock for a test project
```

The SQL was tested on a real Postgres with Supabase-style auth stubs: fresh install,
role security (owner / manager / cashier), offline-safe sale retries, voids, stock
counts, low-stock alerts firing once, and price changes while a tablet is offline.

---

## Step 1 — Supabase (about 10 minutes)

1. Create a project at supabase.com (free is fine for building; use Pro when the club goes live
   because free projects pause after a week of no use).
2. **SQL Editor → New query** → paste all of `supabase/schema.sql` → **Run**.
3. (Test project only) run `supabase/seed_demo.sql` to get 12 demo products with stock.
4. **Authentication → Users → Add user** → create YOUR owner account (email + password).
   The first account ever created automatically becomes the **owner**.
5. **Authentication → Sign In / Providers** → turn **OFF** "Allow new users to sign up".
   After this, staff accounts are only created by the owner inside the app.
6. Copy from **Project Settings → API**: the Project URL and the `anon` public key.
   (Never put the `service_role` key in the app. It only goes in Edge Function secrets.)

## Step 2 — Run the agent

```bash
mkdir club-pos && cd club-pos
# copy the contents of club-pos-kit/ into this folder (PROMPT.md, README.md, supabase/)
git init
opencode
```

Then paste this as your first message in opencode (or save it as a command):

> Read PROMPT.md fully, then supabase/schema.sql fully, then follow PROMPT.md exactly,
> starting with Phase 0. Use subagents via the Task tool as described. Do not ask me questions.

Tips for free Nemotron subagents:
- If a subagent returns junk or half-done work, tell the orchestrator: "Reject it. Re-dispatch with the
  exact error output and a smaller scope." The prompt already tells it to verify with
  `typecheck + lint + test + build` after every task.
- If the orchestrator itself is a weak model, run it wave by wave: "Do Phase 0 only", review,
  then "Do Wave 1", review, and so on (the waves are in section 10 of PROMPT.md).
- Review these parts yourself, they hurt most if wrong: `src/sync/**` (offline queue),
  `src/lib/money.ts`, and anything touching roles. Everything else is easier to fix later.

## Step 3 — Env + run

Create `.env` in the app folder (the agent will also make `.env.example`):

```
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
VITE_APP_NAME=Club POS
VITE_VAPID_PUBLIC_KEY=   # filled in Step 4
```

```bash
npm install
npm run dev
```

## Step 4 — Notifications for owners (after the app works)

1. Generate push keys: `npx web-push generate-vapid-keys` → public goes in `.env`,
   private goes in Supabase secrets.
2. Install the Supabase CLI, log in, link the project, then:
   ```bash
   supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com WEBHOOK_SECRET=some-long-random-string
   supabase functions deploy notify-owners create-staff
   ```
3. Supabase dashboard → **Database → Webhooks → Create**: table `alerts`, event `INSERT`,
   type **Supabase Edge Functions** → `notify-owners`, add header `x-webhook-secret` = the same secret.
4. Optional extras: email (Resend) and SMS (Africa's Talking) env vars are listed in PROMPT.md §7.1.
   Push alone is enough to start. iPhones only get push after the PWA is added to the Home Screen.

## Step 5 — Check the stuff only you can check

These decide details the agent had to assume (it records its assumptions in `docs/ASSUMPTIONS.md`):
- Does the club have a POS machine / printer? (Receipts print through the browser for now.)
- Barcodes or tap-on-screen? (Both are supported.)
- Do customers run tabs? (Supported.)
- Real prices, categories and opening stock: use the CSV import screen, not the demo seed.

## Later: M-Pesa

`payments` already has the columns for STK Push (`mpesa_checkout_request_id`, `mpesa_receipt`,
status `pending → confirmed`). Until then cashiers type the M-Pesa code, and a payment without a code
is recorded as `pending` so the owner can see it needs confirming.
