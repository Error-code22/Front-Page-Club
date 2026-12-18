# MASTER PROMPT — Build "Club POS" (offline-first PWA + Supabase)

You are the **ORCHESTRATOR** agent. Your job is to build a complete, production-quality point-of-sale web app from scratch in this repository by **planning first, then delegating to subagents (Task tool)**, then integrating and verifying their work. You do not stop at a skeleton: deliver a working app that I can deploy and a small club can use on a Friday night.

Read this whole document before doing anything. Then read `supabase/schema.sql` completely — it is the **source of truth** for the database. Do not invent tables, columns, enums or RPC names that are not in it.

---

## 0. HOW TO WORK (read twice)

1. **No questions.** I am not available while you work. If something is ambiguous, pick the safest sensible default, and write it into `docs/ASSUMPTIONS.md` (one line each). Keep going.
2. **Plan before code.** Phase 0 produces `docs/PLAN.md` and `docs/CONTRACTS.md` (see §9). No feature code until those exist.
3. **Delegate with small, sharply scoped tasks.** Subagents are cheap models with limited context. Every subagent task you write MUST contain: (a) goal in one sentence, (b) exact files it OWNS and may create/edit, (c) files it may only READ, (d) the interfaces it must implement or consume (copy them in — do not say "see above"), (e) acceptance criteria as a checklist, (f) the commands it must run before reporting done. One task should be completable in roughly 150–400 lines of new code. If bigger, split it.
4. **File ownership is law.** Two agents never edit the same file. Shared types live in `src/types/` and `docs/CONTRACTS.md` and are written by YOU in Phase 0 and then frozen. If a subagent needs a contract change, it reports back to you; you change it and notify the others.
5. **Verify, never trust.** After every subagent returns: run `npm run typecheck && npm run lint && npm run test -- --run && npm run build`. Read the diff. If anything fails or is fake/stubbed, send it back with the exact error. A subagent saying "done" is not evidence; a green build plus reading the code is.
6. **Run subagents in parallel only when their file ownership does not overlap and their dependencies are done.** See the dependency order in §10.
7. **Never leave TODO stubs that look like features.** If something is intentionally deferred (M-Pesa), it is a clearly labelled stub file with a doc comment, not a fake implementation.
8. **Small files.** Keep every file under ~300 lines. Split components/hooks. No god-files.
9. **Commit as you go** with clear messages (`git init` if needed), one commit per finished task.
10. At the end, produce `docs/FINAL_REPORT.md` (see §13).

---

## 1. PRODUCT CONTEXT

- A **small club (bar/club) in Kenya** needs a POS to: sell drinks and food fast, keep inventory and stock accurate, keep honest sales records, and let **owners/admins watch the business remotely** from their phones.
- Currency **KES**. Timezone **Africa/Nairobi**. Language **English** (UI copy simple, Kenyan-friendly; Swahili labels optional later).
- Users: **cashiers/bartenders** (fast, one-handed, busy, dim lights, sometimes bad internet), **managers** (stock, voids, reports), **owners** (everything, staff, remote monitoring, alerts).
- **The internet at the club is unreliable. Selling must NEVER be blocked by connectivity.** This is the #1 design constraint.
- M-Pesa (Safaricom Daraja STK Push) integration comes **later**. Design for it (the `payments` table already supports it) but do not implement it now beyond: cashier types the M-Pesa confirmation code manually.
- Primary device: cheap Android phones/tablets in Chrome, installed as a PWA. Owners also use phones. Laptop browser for admin screens. iPhone must work too (best effort).
- The developer is a solo student; **keep dependencies few, code boring and readable, docs clear.**

---

## 2. NON-NEGOTIABLE RULES (invariants)

These come from the database design. The UI/code must respect them; do not "optimise" them away.

1. **Stock is a ledger.** Never write "set stock to N". Stock changes only via `stock_movements` (through the RPCs below). Current stock = `stock_levels.quantity` (trigger-maintained cache).
2. **Sales are append-only.** No edit, no delete. Mistakes are fixed with `void_sale(sale_id, reason)` by manager/owner. The UI must have no "edit sale" or "delete sale" feature anywhere.
3. **Sales are created only via `create_sale` RPC** and are **idempotent**: the **client generates the sale UUID** (`crypto.randomUUID()`) and may retry the same payload any number of times safely.
4. **The client never decides prices.** The server prices each sale at the price in force at `sold_at`. The client shows its cached price for the cashier's convenience, then adopts the server's `total` after sync. Never send a price in the payload.
5. **Cashiers never see cost prices or profit.** Cost lives in `product_costs` (manager+ only RLS). Don't request it for cashier sessions; don't cache it on cashier devices; don't render it for cashiers. Role checks in the UI are for UX only — RLS is the real security. Never put the service-role key in the client.
6. **Roles**: `owner` > `manager` > `cashier`. Cashier: sell, open/close own shift, view own sales/receipts, add customers, record tab payments. Manager adds: products, categories, restock, spoilage, stock counts, voids, reports, alerts, shifts of everyone. Owner adds: staff management, settings, audit log.
7. **Soft delete only.** Products/customers are deactivated (`is_active=false`), never deleted.
8. **Low-stock alerts** are created by the DB trigger only when stock *crosses* the threshold. The app never creates alerts; it displays and acknowledges them (`acknowledge_alert`).
9. **Manager/owner actions that change stock, void sales, edit products** are **online-only** in v1. Show a clear "You're offline — this needs internet" message instead of queueing them.
10. **Sell flow, shifts, customers, tab payments** work **offline** via the outbox (§5).
11. **Money**: do all arithmetic in integer cents on the client (`src/lib/money.ts` with `toCents`, `fromCents`, `formatKES`, sum helpers). Never use floating point for totals. DB values are `numeric(12,2)`.
12. **Accessibility/usability for a dark, loud club**: min tap target 48px, high contrast, dark theme default, big numerals, no tiny text, no hover-only actions, confirm destructive actions (void) with a typed/explicit step.

---

## 3. TECH STACK (decided — do not substitute)

- **Vite + React 18 + TypeScript (strict)**. Package manager: **npm**.
- **Tailwind CSS** for styling (mobile-first, dark theme default, light optional).
- **react-router-dom** (HashRouter is NOT needed; use BrowserRouter with SPA fallback config).
- **vite-plugin-pwa** (Workbox, `registerType: 'prompt'`, precache app shell, runtime caching for fonts/images). Manifest with name from `VITE_APP_NAME`, icons 192/512/maskable (generate simple placeholder icons programmatically), `display: standalone`, `theme_color` dark.
- **@supabase/supabase-js v2** (auth + rpc + realtime + queries).
- **Dexie** + **dexie-react-hooks** for the local IndexedDB database (the UI reads from local DB via `useLiveQuery`; network sync happens separately).
- **zod** for validating RPC payloads/responses and forms.
- **recharts** only in the dashboard (lazy-loaded). No other UI frameworks. Small icon set: **lucide-react**.
- **Vitest** + **@testing-library/react** + **fake-indexeddb** for tests. ESLint + Prettier. `npm run typecheck`, `lint`, `test`, `build` scripts must exist.
- **Supabase Edge Functions** (Deno/TypeScript) in `supabase/functions/`.
- Deployment target for the web app: static hosting (Cloudflare Pages / Netlify / Vercel). Provide `public/_redirects` (`/* /index.html 200`) and a short deploy doc.

Environment variables (client, in `.env.example`; never commit real `.env`):
```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_APP_NAME=Club POS
VITE_VAPID_PUBLIC_KEY=
```

---

## 4. REPOSITORY LAYOUT (create exactly this; add files inside as needed)

```
/
├─ PROMPT.md                      (this file, leave it)
├─ README.md                      (already provided — you may extend, do not delete)
├─ supabase/
│  ├─ schema.sql                  (provided, DO NOT MODIFY)
│  ├─ seed_demo.sql               (provided)
│  └─ functions/
│     ├─ _shared/                 (cors.ts, supabase admin client, auth helper)
│     ├─ notify-owners/index.ts
│     ├─ create-staff/index.ts
│     └─ mpesa/README.md          (STUB ONLY: design notes for Daraja STK push, no code)
├─ docs/
│  ├─ PLAN.md  CONTRACTS.md  ASSUMPTIONS.md  FINAL_REPORT.md
│  ├─ SETUP.md  DEPLOY.md  USER_GUIDE.md  QA_CHECKLIST.md
├─ public/                        (icons, _redirects)
├─ src/
│  ├─ main.tsx  App.tsx  routes.tsx  index.css
│  ├─ types/                      (db.ts = hand-written row/RPC types mirroring schema.sql; domain.ts)
│  ├─ lib/                        (money.ts, supabase.ts, env.ts, time.ts, ids.ts, errors.ts)
│  ├─ db/                         (dexie.ts schema, repositories)
│  ├─ sync/                       (outbox.ts, engine.ts, pull.ts, realtime.ts, status.ts)
│  ├─ auth/                       (AuthProvider, useAuth, RequireRole, session cache)
│  ├─ features/
│  │  ├─ sell/        (POS screen, cart, payment sheet, receipt)
│  │  ├─ sales/       (history, receipt viewer, void)
│  │  ├─ inventory/   (list, product form, restock, stock count, spoilage, movement history)
│  │  ├─ alerts/      (alert list, acknowledge, push enable)
│  │  ├─ customers/   (customers, tabs, settle tab)
│  │  ├─ shifts/      (open/close shift, cash-up)
│  │  ├─ dashboard/   (owner/manager remote dashboard + reports)
│  │  ├─ staff/       (owner: list, create via edge fn, role, deactivate)
│  │  └─ settings/    (owner settings, device settings, sync status)
│  ├─ components/                 (Button, Sheet, Modal, Toast, NumberPad, SearchBox, EmptyState, OfflineBadge, ...)
│  └─ test/                       (setup, fixtures)
├─ index.html  vite.config.ts  tailwind.config.ts  tsconfig*.json  package.json  .env.example
```

---

## 5. OFFLINE-FIRST ARCHITECTURE (the heart of the app — specify precisely)

### 5.1 Local database (Dexie) tables
- `products` (mirror of server `products` for active+inactive, incl. `updated_at`)
- `categories`
- `stockLevels` (`product_id`, `quantity`, `updated_at`)
- `customers`
- `settings` (key/value)
- `outbox` — `{ id (uuid, = client op id), type, payload, status: 'pending'|'sending'|'failed', attempts, lastError, createdAt, nextAttemptAt }`
- `localSales` — a local copy of every sale this device created (id, localRef, payload snapshot, computed local total, serverReceiptNo?, serverTotal?, synced boolean, createdAt) so receipts and "today's sales" work offline.
- `meta` — `deviceId` (generated once, e.g. `TAB-` + 4 random chars; editable in settings), pull cursors per table, cached profile/role, cached `lastSyncAt`.

### 5.2 Rules
1. The UI **always reads from Dexie** (`useLiveQuery`). Network code only moves data between Dexie and Supabase.
2. **Selling** = write a `localSales` row + an `outbox` item of type `create_sale`, update local "available stock" optimistically, show receipt immediately. Never await the network in the sell path.
3. **Available stock shown to cashier** = `stockLevels.quantity` − (sum of quantities of this device's un-synced sales). Negative is allowed (club reality) but show it in red as a warning, never block a sale because of stock.
4. **Local receipt number**: `${deviceId}-${zero-padded counter}` (`localRef`). After sync, store the server `receipt_no` and show both.
5. Outbox types supported offline: `create_sale`, `open_shift`, `close_shift`, `add_customer` (direct insert), `record_tab_payment`. Everything else is online-only.
6. **Sync engine** (`src/sync/engine.ts`): process the outbox FIFO. Triggers: app start, `online` event, `visibilitychange` to visible, manual "Sync now" button, and a 30-second interval while online and the outbox is non-empty. Use exponential backoff with jitter per item (cap 5 min).
7. **Error classification** (must be unit-tested):
   - Network failure / timeout / HTTP 5xx / 401 after a failed refresh → **retryable**: keep `pending`, back off, stop processing further items this cycle.
   - Business error from the RPC (HTTP 4xx / Postgres exception message e.g. "unknown product", "payments (x) must equal the sale total") → **permanent**: mark item `failed` with the message, **do not block the rest of the queue**, surface it in the Sync Issues screen (manager/owner can see all; cashier sees own). Offer "Retry" and (manager/owner only) "Dismiss".
   - A response with `duplicate: true` counts as success.
8. On success of `create_sale`: store server `receipt_no`/`total` in `localSales`, mark synced, then trigger a **pull**.
9. **Pull** (`src/sync/pull.ts`): fetch `products` and `stock_levels` with `updated_at > cursor`, plus `categories`, `customers`, `settings` (small; full refresh). Upsert into Dexie in a transaction. Run on app start, after outbox drains, every 60s while online and visible, and on Realtime events.
10. **Realtime** (`src/sync/realtime.ts`): subscribe (when online and logged in) to `stock_levels`, `products` (all roles), and `alerts` (manager/owner) → update Dexie / show toast + badge. Must clean up channels on logout and reconnect on `online`.
11. **Session offline**: supabase-js persists the session; additionally cache `{ userId, role, fullName, isActive }` in `meta`. If the app opens offline with a cached session, let the user in with the cached role. When back online, refresh profile; if `is_active=false` or role changed, apply it immediately (log out if deactivated).
12. **Sync status UI**: a small persistent indicator (header) showing: Online/Offline, number of unsynced sales, "last synced 2 min ago", a red dot if any `failed` items. Tapping opens the Sync screen listing outbox items with status and errors.
13. Never lose data: outbox writes and `localSales` writes happen in **one Dexie transaction**. Add a "Export unsynced sales as JSON" button in Sync screen (safety net).
14. **Clock**: always send `sold_at` as ISO string from the device at the moment of sale.

### 5.3 RPC / table contract (exact — the schema is authoritative)

| Purpose | Call | Notes |
|---|---|---|
| Create sale | `rpc('create_sale', { p_sale })` | payload below; idempotent |
| Void sale | `rpc('void_sale', { p_sale_id, p_reason })` | manager/owner, online-only |
| Receipt fetch | `rpc('get_receipt', { p_sale_id })` | JSON: sale+items+payments; for sales not in local DB |
| Restock/spoilage/adjust | `rpc('add_stock_movement', { p_product_id, p_type, p_quantity, p_reason })` | types: `opening`,`restock`,`spoilage`,`adjustment` |
| Stock count | `rpc('stocktake_count', { p_product_id, p_counted, p_reason })` | books the difference |
| Acknowledge alert | `rpc('acknowledge_alert', { p_alert_id })` | |
| Open shift | `rpc('open_shift', { p_id, p_opening_float })` | `p_id` client UUID, idempotent |
| Close shift | `rpc('close_shift', { p_shift_id, p_counted_cash, p_notes })` | returns expected/counted/variance |
| Tab payment | `rpc('record_tab_payment', { p_customer_id, p_amount, p_method, p_reference })` | method ≠ `tab` |
| Customer balances | `rpc('get_customer_balances')` | table of balances |
| Catalogue CRUD | `from('products'|'categories'|'product_costs').insert/update` | manager+ only by RLS |
| Customers | `from('customers').insert` (staff) / `.update` (manager+) | |
| Reports | `from('v_daily_sales'|'v_sales_by_method'|'v_product_performance'|'v_stock_overview')` | `security_invoker` views |
| Audit | `from('audit_log').select` | owner only |
| Push subscribe | `from('push_subscriptions').upsert(...)` | own rows; columns `endpoint,p256dh,auth_key,user_agent` |
| Settings | `from('settings').select/upsert` | owner writes |

`create_sale` payload (zod-validate it before queuing):
```json
{
  "id": "uuid-from-device",
  "device_id": "TAB-7K2F",
  "local_ref": "TAB-7K2F-000123",
  "sold_at": "2026-12-18T20:15:00+03:00",
  "customer_id": null,
  "shift_id": null,
  "notes": null,
  "discount": 0,
  "items":    [ { "product_id": "uuid", "quantity": 2 } ],
  "payments": [ { "method": "cash", "amount": 600, "tendered": 1000 } ]
}
```
Rules: `payments[].amount` must sum exactly to the sale total (change is NOT included; `tendered` carries cash handed over). `method` ∈ `cash|mpesa|card|tab`. `tab` requires `customer_id`. `mpesa` with a typed `reference` is recorded confirmed; without one it is `pending`. `discount` is honoured only for manager/owner sessions (cashier UI must not show a discount control). Split payments (e.g. part cash, part M-Pesa) are supported.

---

## 6. FEATURE SPECIFICATION (screens)

Global shell: top bar (club name, sync indicator, user menu), bottom tab bar on mobile (Sell, Sales, Stock, More) that adapts by role; side nav on ≥1024px. Role-gated routes with `RequireRole`. Toasts for results. A global error boundary. Install-prompt hint for PWA. "New version available — Reload" prompt from the service worker.

### 6.1 Auth
- Email + password login (Supabase Auth). **No public sign-up screen** (owner account is created once in the Supabase dashboard; staff are created by the owner via the `create-staff` edge function). Include a first-run help note in `docs/SETUP.md`.
- Show friendly errors, "forgot password" via Supabase reset email (simple screen).
- On login: load profile, cache role, run first full pull. If `is_active=false`: sign out with a clear message.
- Inactivity lock (optional setting, default off): re-prompt password after N minutes.

### 6.2 Sell (the most important screen; optimise ruthlessly)
- Layout (phone): category chips row (horizontally scrollable, "All" + categories + "Favourites"), search box (name/SKU/barcode; **autofocus-friendly for USB barcode scanners that type + Enter**: exact barcode match adds the item instantly), product grid of big tiles (name, price, stock badge: green ok / amber low / red out / "—" untracked). Tap = add 1; tap again = +1. Long-press or tap the cart line = quantity pad. Out-of-stock tiles are still sellable (warn only).
- Cart as a bottom sheet / side panel on tablets: lines with qty −/+ and remove, subtotal, total (huge), "Charge" button. Clear cart with confirm. Park/hold cart (keep up to 5 held carts, stored locally) — useful when a customer walks off.
- **Payment sheet**: choose Cash / M-Pesa / Card / Tab (tab requires picking or quickly creating a customer). Cash: number pad + quick-amount buttons (exact, 100, 200, 500, 1000, 2000), shows **change due** in large text. M-Pesa: field for confirmation code (optional now; if left empty the payment is recorded pending), optional phone. Split payments: add a second method for the remainder. Manager/owner only: discount field (amount) with required note.
- On confirm: create sale locally + outbox in one transaction, clear cart, show **success screen** (receipt no., total, change) with buttons: **Print**, **Share (WhatsApp/Web Share API text)**, **New sale**. Must complete in under ~300 ms with no network.
- **Receipt**: `src/features/sell/Receipt.tsx` + print CSS for 58mm and 80mm thermal paper widths via `window.print()` (`@media print`, monospace, no colours). Includes club name, local ref / server receipt no., date, cashier, lines, total, payments, change, footer from settings. Plain-text receipt generator for sharing (`receiptToText()`), unit-tested.
- Requires an **open shift**? Make it a setting (`require_open_shift`, default false). If true, Sell shows "Open shift to start selling".
- Quantity limit sanity (max 99 per line without confirm).

### 6.3 Sales history
- Cashier: today's sales **made on this device/by me** (from `localSales` + fetched own sales when online), with sync badge (Synced / Waiting / Failed). Tap → receipt viewer (reprint).
- Manager/owner: any day, any cashier (online), filters (date range, cashier, payment method, status voided), totals. Tap → receipt with **Void** button → modal requiring a reason (min 3 chars) and a second confirm tap → `void_sale`. Voided sales show a clear VOID badge and the reason.
- No edit/delete anywhere.

### 6.4 Inventory (manager/owner; cashier gets a read-only stock list)
- Stock list from `v_stock_overview` data in Dexie: search, filter (All / Low / Out / Inactive), sort (name, quantity, status), category grouping, colour-coded status.
- **Add/Edit product** form (zod): name, category (create inline), unit, price, cost price (writes `product_costs`), barcode (scan or type), SKU, low-stock threshold, track stock toggle, active toggle, image optional (skip upload in v1). Validate unique barcode/SKU with friendly errors. Price edits are audited by the DB; show a "price changed" note.
- **Restock** screen: pick product (or scan), quantity, optional note → `add_stock_movement(... 'restock')`. Support **bulk restock** (a list: scan/search product, quantity, submit all, show per-line result).
- **Spoilage/Wastage**: quantity + required reason (`spoilage`).
- **Stock count (stocktake)**: list products, type counted numbers, preview the differences (system vs counted vs delta), submit → `stocktake_count` per changed line, with a summary report. Allow saving a count in progress locally.
- **Movement history** per product (online, manager+): table from `stock_movements` (type, qty, reason, who, when).
- **Opening stock** (first-time setup wizard): import by typing or **CSV paste/upload** (name, category, price, cost, opening qty, threshold, barcode) with a preview and validation, then create products + `opening` movements. This is how the club goes live quickly. Provide a downloadable CSV template.

### 6.5 Alerts
- Badge on nav for unacknowledged alerts (manager/owner). List with product, "Low: 4 left (reorder at 12)" / "Out of stock", time, **Acknowledge** button (`acknowledge_alert`), and a shortcut to Restock that product.
- **Enable notifications on this device** button: registers the service worker push subscription (VAPID public key), upserts into `push_subscriptions`. Show current permission state; handle iOS "install to home screen first" with an instructions card; handle denied state. Toggle "notify me about low stock" (`profiles.notify_low_stock`).

### 6.6 Customers & tabs
- Customer list/search/add (name, phone). Tab balance from `get_customer_balances`. **Settle tab**: amount + method (cash/mpesa/card) + reference → `record_tab_payment`. Selling on tab requires a customer. Show a customer's tab history (manager+).

### 6.7 Shifts (cash-up)
- Open shift (opening float) → idempotent client UUID. Close shift: to keep cashiers honest, the cashier enters **counted cash first** (the screen must NOT reveal the expected amount beforehand); the server then returns expected & variance, shown only after submission. Managers see all shifts, variances, notes.

### 6.8 Dashboard (manager/owner; the "remote admin" — must be great on a phone)
- Date selector (Today default, Yesterday, 7d, 30d, custom). All numbers in **Africa/Nairobi** day boundaries (use the views' `day` column).
- Cards: Revenue, #Sales, Avg sale, Voids (count + value), Discounts, Cash vs M-Pesa vs Card vs Tab split.
- Charts (recharts, lazy): revenue by day, revenue by method, top 10 products by units and by revenue, **profit** (revenue − cost, owner/manager only).
- **Low/out of stock panel** (live via Realtime) with one-tap restock.
- Cash-up variances list. Staff performance (sales per cashier), voids by user (fraud signal).
- Pull-to-refresh/refresh button; works only online but shows last-loaded data cached from the previous load when offline.
- CSV export of the selected range (sales, products performance).

### 6.9 Staff (owner)
- List staff (from `profiles`), role, active, last seen optional. **Create staff** form (name, email, phone, role, temporary password) → calls `create-staff` edge function. Change role / deactivate via `profiles` update (DB trigger protects the last owner; show its error nicely). Reset password link.

### 6.10 Settings
- Owner: club name, receipt footer, default low-stock threshold, require-open-shift, auto-lock minutes. Writes `settings`.
- Device: deviceId rename, receipt paper width (58/80mm), sound on/off, theme, "Sync now", "Export unsynced sales".
- About: app version, build time, environment check (shows if env vars/VAPID missing).
- Owner: Audit log viewer (read-only table, filters by action/date).

---

## 7. EDGE FUNCTIONS (Deno / TypeScript, in `supabase/functions/`)

Use `Deno.serve`, CORS handled in `_shared/cors.ts`. Never log secrets. Return JSON with clear status codes.

### 7.1 `notify-owners`
- Triggered by a **Supabase Database Webhook** on `INSERT` into `public.alerts` (I will configure it in the dashboard; document the exact steps in `docs/SETUP.md`). The webhook sends header `x-webhook-secret`; reject if it doesn't equal env `WEBHOOK_SECRET`.
- Payload: `{ type:'INSERT', table:'alerts', record:{...} }`. Also support `{ mode: 'sweep' }` (manual/cron) that processes all alerts with `processed_at is null`.
- Using the **service-role** client: load the alert + product (name, unit) ; recipients = profiles where `role in ('owner','manager') and is_active and notify_low_stock`.
- Channels (each optional, skip silently if its env vars are absent):
  1. **Web Push** via `npm:web-push` (VAPID env: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`). Remove subscriptions that return 404/410.
  2. **Email** via Resend HTTP API (`RESEND_API_KEY`, `NOTIFY_FROM_EMAIL`).
  3. **SMS** via Africa's Talking HTTP API (`AT_USERNAME`, `AT_API_KEY`, `AT_SENDER_ID` optional) to profiles that have a phone. Normalise Kenyan numbers to `+2547XXXXXXXX`.
- Message: `LOW STOCK: Tusker Lager 500ml — 5 left (reorder at 12)` / `OUT OF STOCK: ...`. Push payload includes `url: '/alerts'` and `tag: 'alert-<id>'`.
- Idempotent: if `processed_at` is already set, return 200 without sending. After attempting delivery, set `processed_at = now()` (even if some channels failed; log failures to console without PII).
- Group messages: if several alerts arrive within seconds, it is fine to send one per alert (keep it simple).

### 7.2 `create-staff`
- Requires a valid user JWT in `Authorization`; verifies the caller is an **active owner** (query `profiles` with the user's token). Body: `{ email, password, full_name, phone?, role }` (zod/manual validation, role ∈ manager|cashier|owner, password ≥ 8).
- Uses the **service-role** client `auth.admin.createUser({ email, password, email_confirm: true, user_metadata:{ full_name } })`. The DB trigger creates the profile (as cashier because an owner already exists); then update that profile row (service role) to set `role`, `phone`, `full_name`. Return `{ id }`. Handle "email already exists".

### 7.3 `mpesa/` — STUB ONLY
- `supabase/functions/mpesa/README.md` documents the future design: STK Push request (`/mpesa/stkpush/v1/processrequest`), callback endpoint that updates `payments.status` using `mpesa_checkout_request_id`, and the UI flow (pending → confirmed). **Write no code.**

Add `supabase/config.toml` entries only if required; otherwise document `supabase functions deploy notify-owners create-staff` and `supabase secrets set ...` in `docs/SETUP.md`.

### 7.4 Service worker push handling
- With vite-plugin-pwa use `injectManifest` strategy so you can write a custom `src/sw.ts` that handles `push` (show notification with title/body/tag/url) and `notificationclick` (focus or open the `url`). Keep Workbox precaching. Test that `build` succeeds.

---

## 8. QUALITY BAR

- **TypeScript strict, no `any`** (use `unknown` + zod). No unused code. ESLint clean.
- **Tests (Vitest)** — required at minimum for: `money.ts` (rounding, split, change), cart totals, outbox error classification, sync engine ordering/backoff/idempotent retry (mock Supabase), local available-stock calculation, `receiptToText`, CSV import parsing/validation, role guards. Use `fake-indexeddb`.
- **Performance**: Sell screen renders 300 products smoothly (virtualise or memoise tiles); initial JS < ~250 KB gzip for the sell route (lazy-load dashboard/charts/CSV libs).
- **Resilience**: every network call has a timeout (e.g. 15 s) and error mapping to friendly messages (`src/lib/errors.ts`). Never show raw Postgres errors to cashiers; do show the useful part to managers.
- **Security**: no service-role key in client code or repo; `.env` in `.gitignore`; no secrets in logs; escape/validate all user input; Edge Functions verify caller role.
- **UX copy** short and clear. Empty states everywhere. Loading skeletons, not spinners-only.
- **Docs** a student can follow: `SETUP.md` (Supabase project, run SQL, create owner, disable signups, env vars, deploy functions, webhook, VAPID key generation command, hosting), `DEPLOY.md`, `USER_GUIDE.md` (cashier / manager / owner one-pagers), `QA_CHECKLIST.md` (manual test script including airplane-mode scenarios).

---

## 9. PHASE 0 — PLAN & CONTRACTS (you do this yourself, no subagents)

1. Read `supabase/schema.sql` fully. List the tables, enums, RPCs and views you will use.
2. Scaffold the project (`npm create vite@latest . -- --template react-ts`, install deps from §3, configure Tailwind, ESLint, Prettier, Vitest, vite-plugin-pwa with `injectManifest`, path alias `@/` → `src/`). Make `npm run typecheck && npm run lint && npm run test -- --run && npm run build` pass on the empty shell. Commit.
3. Write `src/types/db.ts` (row types + RPC arg/return types + enums mirroring `schema.sql` exactly) and `src/types/domain.ts` (Cart, CartLine, OutboxItem, LocalSale, etc.).
4. Write `src/lib/money.ts`, `src/lib/ids.ts`, `src/lib/errors.ts`, `src/lib/supabase.ts`, `src/lib/env.ts`, `src/db/dexie.ts` (schema from §5.1) yourself — these are the foundation everyone imports.
5. Write `docs/CONTRACTS.md`: for each module, its exported function signatures (e.g. `enqueueCreateSale(cart, payments, opts): Promise<LocalSale>`, `useAvailableStock(productId)`, `syncNow()`, `pullAll()`, `useSyncStatus()`, `useAuth()`, `RequireRole`), and file ownership per subagent.
6. Write `docs/PLAN.md`: tasks T1…Tn with dependencies (use §10 as the starting point), each with owner file list and acceptance criteria.
7. Only then start delegating.

---

## 10. SUBAGENT TASK BREAKDOWN & ORDER

Wave 1 (parallel, no overlap):
- **T1 `ui-kit`** — owns `src/components/**`: Button, IconButton, Sheet (bottom sheet), Modal, Toast system, NumberPad, SearchBox, Badge, EmptyState, Skeleton, ConfirmDialog (with typed/explicit confirm), OfflineBadge. Dark theme tokens in Tailwind config extension. Storybook NOT needed; add a simple `/dev/ui` route for visual check (dev only).
- **T2 `sync-engine`** — owns `src/sync/**` and its tests: outbox, engine (classification, backoff), pull, realtime, status hook. Mocks Supabase in tests.
- **T3 `auth`** — owns `src/auth/**`, login/reset screens, `RequireRole`, offline session cache.
- **T4 `edge-functions`** — owns `supabase/functions/**` and `docs/` section for them.

Wave 2 (after Wave 1 merged & green):
- **T5 `sell`** — owns `src/features/sell/**` (POS screen, cart store, payment sheet, receipt, hold carts, scanner input).
- **T6 `inventory`** — owns `src/features/inventory/**` (list, forms, restock, spoilage, stocktake, CSV opening-stock import, movement history).
- **T7 `customers-shifts`** — owns `src/features/customers/**` and `src/features/shifts/**`.

Wave 3:
- **T8 `sales-history`** — owns `src/features/sales/**` (history, receipt viewer, void flow).
- **T9 `dashboard`** — owns `src/features/dashboard/**` (cards, charts, exports).
- **T10 `alerts-push`** — owns `src/features/alerts/**` and `src/sw.ts` push handling + subscription logic.
- **T11 `staff-settings`** — owns `src/features/staff/**`, `src/features/settings/**` (incl. sync issues screen, audit log viewer).

Wave 4 (you + QA subagent):
- **T12 `app-shell`** — YOU (or one subagent) wire `App.tsx`, `routes.tsx`, navigation by role, lazy loading, error boundary, PWA update prompt, install hint.
- **T13 `qa-reviewer`** — read-only reviewer: audits the codebase against §2 invariants and §8; lists violations as a checklist in `docs/QA_REPORT.md`. Does not edit source. You then dispatch fixes.
- **T14 `docs`** — writes `SETUP.md`, `DEPLOY.md`, `USER_GUIDE.md`, `QA_CHECKLIST.md`.

After each wave: integrate, run the full verify command, fix, commit.

Subagent prompt template (use it every time):
```
ROLE: You are a focused subagent. Do ONLY this task.
GOAL: <one sentence>
YOU OWN (create/edit only these paths): <paths>
YOU MAY READ: <paths> (do not edit)
INTERFACES TO CONSUME (copy of signatures): <...>
INTERFACES TO PROVIDE: <...>
RULES: strict TS, no any, files < 300 lines, no new dependencies unless listed here: <...>, follow docs/CONTRACTS.md, respect §2 invariants: <list the relevant ones verbatim>.
ACCEPTANCE CRITERIA:
- [ ] ...
BEFORE REPORTING DONE RUN: npm run typecheck && npm run lint && npm run test -- --run && npm run build
REPORT BACK: files created/changed, commands run + results, anything you could not do, any contract change you need.
```

---

## 11. EDGE CASES YOU MUST HANDLE (checklist for builders and reviewers)

- Two devices sell the last bottle while offline → both syncs succeed; stock goes negative; manager sees red; alert fires once on crossing.
- Same sale payload submitted twice (retry after timeout) → one sale (idempotent), UI shows synced.
- Price changed while a device was offline → sale syncs at the price that was in force at `sold_at`; local record updates to the server total.
- A product was deactivated while an offline sale included it → sale still syncs (server allows it).
- Cashier gets deactivated mid-shift → next sync/refresh signs them out; unsynced sales remain exportable.
- Service worker update during an open sale → prompt, never force-reload while a cart is non-empty.
- Device clock wrong (ahead) → server clamps; UI shows a warning if `sold_at` drifts > 5 min from server time after sync.
- Barcode scanner double-fires → debounce identical scans within 150 ms.
- Large catalogue (500+) → search stays instant (index in Dexie, `useDeferredValue`).
- Browser storage eviction risk → call `navigator.storage.persist()` at startup and show a warning card if it returns false.
- Logging out with unsynced sales → block logout with a warning unless synced or exported.
- iOS Safari: push only after install to Home Screen; show instructions, do not break.
- Corrupt/invalid outbox payload → mark failed, don't crash the engine.

---

## 12. EXPLICIT NON-GOALS (do NOT build now)

M-Pesa API calls, multi-branch support, employee payroll, accounting exports beyond CSV, loyalty points, table service/kitchen display, hardware drivers (ESC/POS, Bluetooth printing), image uploads, native apps, i18n framework. Leave clean seams where reasonable and note them in `docs/FINAL_REPORT.md` under "Next steps".

---

## 13. DEFINITION OF DONE & FINAL REPORT

Done = all of:
1. `npm run typecheck && npm run lint && npm run test -- --run && npm run build` green.
2. Manual scenario script in `docs/QA_CHECKLIST.md` was walked through logically against the code, including: sell offline → reconnect → appears server-side once; restock; void; stock count; alert path; role gating; new-version prompt.
3. No violations of §2 found by the QA reviewer (or all fixed).
4. `docs/FINAL_REPORT.md` contains: what was built per screen, architecture summary, how offline sync works (1 page), list of assumptions, known limitations, security notes, exact setup steps recap, and "Next steps" (M-Pesa Daraja, Bluetooth printing, PIN quick-switch, multi-branch, supplier/purchase orders).
5. Repo is committed with a clean working tree.

Final message to me (short): what works, how to run (`npm install && npm run dev`), what I must do in Supabase (the checklist from `docs/SETUP.md`), and anything you consciously skipped.

**Begin with Phase 0 now.**
