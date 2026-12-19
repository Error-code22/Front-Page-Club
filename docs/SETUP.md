# Setup Guide — Front Page Club POS

**Audience:** Club owner / IT person setting up the system for the first time  
**Prerequisites:** A Supabase project, Node.js 20+, Git

---

## 1. Create the Supabase Project

1. Log in to [supabase.com](https://supabase.com) and create a new project named "Front Page Club".
2. Note the project ref (e.g. `ifpltjufzgklulultqcj`) from the dashboard URL.
3. Go to **Settings → API** and copy:
   - Project URL → `VITE_SUPABASE_URL`
   - `anon public` key → `VITE_SUPABASE_ANON_KEY` (the JWT-format key starting with `eyJ...`)

---

## 2. Clone and Configure the App

```powershell
git clone <your-repo-url> Front-Page-Club
cd Front-Page-Club
npm install
```

Create `.env` in the project root:

```
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<paste-the-anon-key>
VITE_APP_NAME=Front Page Club
# Optional — enables push notifications:
VITE_VAPID_PUBLIC_KEY=<from `npx web-push generate-vapid-keys`>
```

> **Never** commit `.env`. It is gitignored. The `service_role` key must never go in `.env` or the client.

---

## 3. Apply the Database Schema

Open the Supabase dashboard → **SQL Editor** → paste the full contents of `supabase/schema.sql` → **Run**.

This creates:

- Tables: `profiles`, `customers`, `shifts`, `sales`, `payments`, `sale_items`, `products`, `categories`, `product_costs`, `stock_levels`, `stock_movements`, `settings`, `alerts`, `audit_log`, `push_subscriptions`
- RPCs: `add_stock_movement`, `stocktake_count`, `open_shift`, `close_shift`, `record_tab_payment`, `create_sale`, `void_sale`, `get_customer_balances`, `acknowledge_alert`
- RLS policies and triggers for all tables

---

## 4. Enable Product Images (Optional)

The app supports product images on tiles. To enable:

1. Open Supabase dashboard → **SQL Editor** → paste `supabase/storage.sql` → **Run**.
2. This creates the public `product-images` bucket with RLS policies.
3. In the app, go to **Stock → Add product** and upload an image.

---

## 5. Create the Owner Account

1. Supabase dashboard → **Authentication → Users → Add user**.
2. Enter email and password, check "Confirm email" (or confirm via the email link).
3. The `handle_new_user` trigger creates a `profiles` row with `role = 'owner'` (first user) or `cashier` (subsequent users).
4. If you need to change a user's role to owner, do it directly in the `profiles` table or via the Staff screen once another owner exists.

---

## 6. Run the App

```powershell
npm run dev
```

Open **http://localhost:5173** and log in with the owner account.

---

## 7. First-Time Setup Checklist

- [ ] Log in as owner
- [ ] Go to **Settings → Club** and set club name, receipt footer, low-stock threshold
- [ ] Go to **Stock → Opening stock** and import your product CSV (or add products manually)
- [ ] Go to **Shifts → Open shift** with your opening float
- [ ] Go to **Sell** and make your first sale
- [ ] Install the PWA: Chrome → install button, or iOS Safari → Share → Add to Home Screen
- [ ] Go to **Settings → Device → Notifications** and enable push (requires VAPID key)

---

## 7.5. Alert Delivery & Sweep Cron (Optional but Recommended)

`notify-owners` sends low-stock alerts by push/email/SMS. It is called two ways:

1. **Webhook** — Supabase Database Webhook on `INSERT` into `public.alerts` (header `x-webhook-secret`).
2. **Sweep** — `POST { "mode": "sweep" }` with the same header. It retries any alert where
   `processed_at IS NULL`; alerts older than 24h are marked processed without sending.

An alert is marked processed only when a channel actually delivered, when no channel is configured,
or when no recipient is reachable. A failed recipient lookup or a failed delivery leaves
`processed_at` NULL so the sweep retries it.

**Run the sweep every 5 minutes** (template: `supabase/migrations/003_alert_sweep_cron.sql`):

1. Deploy `notify-owners` (see `supabase/functions/README.md`).
2. Enable `pg_cron` and `pg_net` in **Database → Extensions**.
3. Open `supabase/migrations/003_alert_sweep_cron.sql`, replace `<PROJECT_REF>` and
   `<WEBHOOK_SECRET>` with your project ref and secret (never commit real values), and run it in
   the **SQL Editor**.
4. Verify: `select jobid, jobname, schedule, active from cron.job where jobname = 'notify-owners-sweep';`

---

## 8. Environment Variables Reference

| Variable                 | Required    | Description                                           |
| ------------------------ | ----------- | ----------------------------------------------------- |
| `VITE_SUPABASE_URL`      | Yes         | Supabase project URL                                  |
| `VITE_SUPABASE_ANON_KEY` | Yes         | Anon key (JWT format)                                 |
| `VITE_APP_NAME`          | No          | Display name (default: "Front Page Club")             |
| `VITE_VAPID_PUBLIC_KEY`  | No          | VAPID public key for push notifications               |
| `VITE_VAPID_PRIVATE_KEY` | Server only | Used by `notify-owners` edge function (not in client) |

---

## 9. Generating VAPID Keys (for Push Notifications)

```powershell
npx web-push generate-vapid-keys
```

Add the public key to `.env` as `VITE_VAPID_PUBLIC_KEY`. The private key goes in your Supabase edge function environment (`notify-owners`).
