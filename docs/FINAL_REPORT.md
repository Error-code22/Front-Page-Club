# Final Report — Front Page Club POS

**Project:** Front Page Club — Offline-first Point of Sale PWA  
**Stack:** Vite 5 + React 18 + TypeScript 5.6 + Tailwind 3 + Dexie + Supabase + Vitest  
**Updated:** 2026-12-19  
**Status:** Complete — ready for production use

---

## 1. Executive Summary

Front Page Club is a complete offline-first POS for a small club in Kenya. The app works offline
(sales, stock, shifts, customers, tabs) and syncs to Supabase when online. The manager/owner side adds
sales history with voids and price-mismatch flags, stock control, alerts, staff management, an audit
log and a reporting dashboard.

After the review pass: **156 tests across 18 files pass**, `npm run typecheck` is clean, `npm run lint`
reports **0 errors and 0 warnings**, and `npm run build` succeeds with the PWA service worker and
vendor-chunked bundles (the old ~686 KB single-chunk warning is gone).

---

## 2. Architecture

```
┌─────────────────────────────────────────┐
│              Browser / PWA              │
│  React UI  →  Dexie (IndexedDB)         │
│     ↑              ↓                    │
│  Sync Engine ←→  Outbox Queue           │
│     ↑              ↓                    │
│  Supabase (PostgreSQL + RLS + Realtime) │
└─────────────────────────────────────────┘
```

**Key design decisions:**

- **UI reads only from Dexie** — never waits on the network for local data.
- **Sales are append-only** via `create_sale` RPC (client UUID, idempotent); if collected money
  differs from the server total, the sale is still saved and `payment_difference` records the gap.
- **Stock changes only via RPCs** (`add_stock_movement`, `stocktake_count`), never direct writes.
- **Money in integer cents** — no floating point for financial calculations.
- **Soft deletes only** — products/customers use `is_active`; staff deactivation never hard-deletes.
- **Manager/owner stock actions online-only** — clear offline message instead of queueing.

---

## 3. Feature & Review Completion

| Task  | Area                                                                          | Status      |
| ----- | ----------------------------------------------------------------------------- | ----------- |
| T1–T4 | Foundation, UI kit, sync engine, auth, edge functions                         | ✅ Complete |
| T5    | Sell (cart, payments, receipts, held carts)                                   | ✅ Complete |
| T6    | Inventory (list, forms, restock, spoilage, stocktake, opening CSV, movements) | ✅ Complete |
| T7    | Customers & shifts (tabs, open/close, cash-up)                                | ✅ Complete |
| T8    | Sales history (receipts, reprints, voids)                                     | ✅ Complete |
| T9    | Dashboard (cards, charts, low stock, variances, CSV export)                   | ✅ Complete |
| T10   | Alerts + push notifications                                                   | ✅ Complete |
| T11   | Staff + settings (club/device/about, sync issues, audit log)                  | ✅ Complete |
| T12   | App shell (routes, nav, PWA prompts, lock screen, error boundary)             | ✅ Complete |
| Bonus | Product image upload to Supabase Storage                                      | ✅ Complete |
| T13   | QA report                                                                     | ✅ Complete |
| T14   | Documentation (SETUP, DEPLOY, USER_GUIDE, QA_CHECKLIST, FINAL_REPORT)         | ✅ Complete |

**Review follow-ups:**

- **Sync-safety patch** — `payment_difference` on sales, idempotent `record_tab_payment` and
  `close_shift`; `schema.sql` includes it and `migrations/002_sync_safety.sql` covers older projects.
- **Alert delivery** — `notify-owners` marks an alert processed only when a channel delivered, no
  channel is configured, or nobody is reachable; failed lookups/deliveries keep `processed_at` NULL
  for retry. Sweep mode gives up on alerts older than 24h. `migrations/003_alert_sweep_cron.sql` is a
  pg_cron + pg_net template calling sweep every 5 minutes.
- **Pull overlap** — incremental pulls use `updated_at >= cursor − 2 minutes`, offset paging ordered
  by `(updated_at, primary key)` and a forward-only cursor, so tied timestamps across page boundaries
  and late-committing rows are never missed. Covered by `src/sync/pull.test.ts`.
- **Price mismatch visibility** — "Price mismatch" badge with the signed difference in manager/owner
  Sales history and the receipt viewer; "Sales with mismatch" dashboard card (count + total signed
  difference, excluding voided sales). Cashiers never see it. `get_receipt` returns
  `payment_difference` (migration 004 for older projects).
- **Cleanup** — lint warnings fixed (push helpers split into `pushHelpers.ts`, memoised inputs),
  `ConfirmDialog` act() warnings fixed, Prettier formatting commit, `files.txt` removed, real README,
  vendor chunking in `vite.config.ts`.
- **Docs** — from-scratch setup consolidated in `docs/SETUP.md`.

---

## 4. Test Results

| Suite           | Tests   | Pass    | Fail  |
| --------------- | ------- | ------- | ----- |
| money           | 12      | 12      | 0     |
| paymentMismatch | 6       | 6       | 0     |
| quantity        | 2       | 2       | 0     |
| cartStore       | 11      | 11      | 0     |
| receiptText     | 6       | 6       | 0     |
| openingCsv      | 7       | 7       | 0     |
| customerHelpers | 9       | 9       | 0     |
| shiftHelpers    | 3       | 3       | 0     |
| salesHelpers    | 13      | 13      | 0     |
| alertHelpers    | 6       | 6       | 0     |
| push            | 18      | 18      | 0     |
| RequireRole     | 6       | 6       | 0     |
| profile         | 2       | 2       | 0     |
| ConfirmDialog   | 6       | 6       | 0     |
| numberPadLogic  | 7       | 7       | 0     |
| outbox          | 27      | 27      | 0     |
| engine          | 11      | 11      | 0     |
| pull            | 4       | 4       | 0     |
| **Total**       | **156** | **156** | **0** |

---

## 5. Build Output

- `npm run build` runs the TypeScript check and Vite production build; PWA service worker `dist/sw.js`
  is generated via `vite-plugin-pwa` (injectManifest).
- Vendor chunks: `vendor-react` (~165 kB), `vendor-supabase` (~229 kB), `vendor-dexie` (~101 kB),
  `vendor-zod` (~54 kB); app entry ~136 kB; charts lazy-loaded (`DashboardCharts` ~440 kB, recharts);
  CSS ~27 kB. Largest chunk is under Vite's 500 kB warning threshold, so the previous 686 kB warning
  is gone.

---

## 6. Deployment

See `docs/DEPLOY.md` for hosting (Cloudflare Pages, Netlify, Vercel) and `docs/SETUP.md` for the
from-scratch Supabase setup.

Required client environment variables (`.env`, never committed):

- `VITE_SUPABASE_URL` — Supabase project URL
- `VITE_SUPABASE_ANON_KEY` — anon / publishable key (never `service_role`)
- `VITE_VAPID_PUBLIC_KEY` — optional, for push notifications

Backend: run `supabase/schema.sql`, create the owner user, turn off sign-ups, deploy `notify-owners`
(`--no-verify-jwt`) and `create-staff`, then apply `migrations/002_sync_safety.sql`,
`migrations/004_receipt_payment_difference.sql`, `migrations/005_alert_webhook.sql` (the `alerts`
INSERT webhook, with URL and secret held in Vault) and `migrations/003_alert_sweep_cron.sql` (the
5-minute retry sweep). Existing projects must run 002 and 004 if they were created before those
changes; fresh projects get both from `schema.sql`, but still need 003 and 005.

---

## 7. Known Limitations

| Limitation        | Details                                                                                                                |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Product images    | Upload UI exists; apply `supabase/storage.sql` to create the public bucket                                             |
| M-Pesa STK Push   | Stub only (`supabase/functions/mpesa/README.md`); cashiers type the confirmation code                                  |
| Multi-branch      | Not in scope                                                                                                           |
| Loyalty points    | Not in scope                                                                                                           |
| Hardware printers | Browser `window.print()` is used; no ESC/POS/Bluetooth driver                                                          |
| Edge Functions    | Deno is not installed in the dev environment, so functions are not typechecked locally (excluded from root tsc/eslint) |

---

## 8. Repository & Next Steps

- **Git:** `main` at https://github.com/Error-code22/Front-Page-Club (public); one commit per review
  task, working tree clean, Prettier-formatted.
- **Source of truth:** `supabase/schema.sql` (includes migration 002 changes and updated
  `get_receipt`); `src/types/db.ts` + `src/types/domain.ts` for shared types.

**Post-release steps:**

1. On existing databases, apply any unrun migrations: `002` if pre-sync-safety, `004` for the receipt
   mismatch field, `005` for the alerts webhook, `003` for the retry sweep.
2. Apply `supabase/storage.sql`, deploy both Edge Functions, and set VAPID/notification secrets.
3. Train staff on Sell, Stock, Shifts and the manager dashboard; monitor Sync Issues in production.
