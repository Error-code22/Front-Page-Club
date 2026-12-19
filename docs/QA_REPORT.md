# QA Report — Front Page Club POS

**Date:** 2026-12-18  
**Reviewer:** Automated QA (T13)  
**Scope:** All features T1–T12, including T8 sales history, T9 dashboard, T10 alerts+push  
**Status:** Complete — all checks green

---

## 1. Verification Summary

| Check                      | Result                                   |
| -------------------------- | ---------------------------------------- |
| `npm run typecheck`        | ✅ Clean                                 |
| `npm run lint`             | ✅ 0 errors                              |
| `npm run test -- --run`    | ✅ 143 passed / 16 files                 |
| `npm run build`            | ✅ Passes (PWA service worker generates) |
| Dev server (`npm run dev`) | ✅ Running at http://localhost:5173      |

---

## 2. Feature Checklist (PROMPT §2 Invariants)

| Invariant                                                   | Status | Notes                                                                                             |
| ----------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------- |
| Stock is a ledger — changes only via `stock_movements` RPCs | ✅     | Restock, spoilage, stocktake, opening stock all use `add_stock_movement` / `stocktake_count` RPCs |
| Sales append-only via `create_sale`                         | ✅     | No edit/delete; void only via `void_sale` RPC (manager/owner, online)                             |
| Client never sends prices                                   | ✅     | Cart unit prices are local; payload contains only product_id + quantity                           |
| Cashiers never see cost/profit                              | ✅     | `product_costs` not queried/rendered for cashier role                                             |
| Manager/owner stock changes online-only                     | ✅     | Clear "You're offline — this needs internet" message when `!navigator.onLine`                     |
| Soft deletes only                                           | ✅     | Products/customers use `is_active`; staff deactivation never hard-deletes                         |
| Integer cents everywhere                                    | ✅     | `toCents`/`fromCents`/`formatKES` used throughout                                                 |
| 48px tap targets                                            | ✅     | `min-h-tap`/`min-w-tap` or `h-12` on all interactive elements                                     |
| Role checks are UX only; RLS is real security               | ✅     | Supabase RLS policies enforce access; UI role checks are secondary                                |
| No `any`, no service-role key in client                     | ✅     | Strict TS; anon key only                                                                          |

---

## 3. Role Capability Verification

| Capability                      | Cashier | Manager | Owner |
| ------------------------------- | ------- | ------- | ----- |
| Sell                            | ✅      | ✅      | ✅    |
| Stock list (read-only)          | ✅      | ✅      | ✅    |
| Product add/edit                | ❌      | ✅      | ✅    |
| Restock / spoilage / stocktake  | ❌      | ✅      | ✅    |
| Opening stock CSV import        | ❌      | ✅      | ✅    |
| Customers list/add              | ✅      | ✅      | ✅    |
| Customer edit / deactivate      | ❌      | ✅      | ✅    |
| Settle tab                      | ✅      | ✅      | ✅    |
| Open / close own shift          | ✅      | ✅      | ✅    |
| View all shifts / variances     | ❌      | ✅      | ✅    |
| Sales history (own, today)      | ✅      | ✅      | ✅    |
| Sales history (any day/cashier) | ❌      | ✅      | ✅    |
| Void sale                       | ❌      | ✅      | ✅    |
| Alerts list / acknowledge       | ❌      | ✅      | ✅    |
| Push notifications              | ❌      | ✅      | ✅    |
| Dashboard                       | ❌      | ✅      | ✅    |
| Staff management                | ❌      | ❌      | ✅    |
| Settings (club)                 | ❌      | ❌      | ✅    |
| Settings (device)               | ✅      | ✅      | ✅    |
| Audit log                       | ❌      | ❌      | ✅    |

---

## 4. Edge Case Handling (PROMPT §11)

| Edge Case                                                             | Status | Implementation                                                    |
| --------------------------------------------------------------------- | ------ | ----------------------------------------------------------------- |
| Two devices sell last bottle offline → both sync, stock goes negative | ✅     | Local available stock allows negative; sync engine processes FIFO |
| Offline sell → reconnect → appears server-side                        | ✅     | Outbox `create_sale` queued, synced on reconnect                  |
| Shift open/close offline → sync when online                           | ✅     | `enqueueOpenShift`/`enqueueCloseShift` via outbox                 |
| Tab payment offline → sync                                            | ✅     | `enqueueRecordTabPayment` via outbox                              |
| Customer add offline → sync                                           | ✅     | `enqueueAddCustomer` via outbox                                   |
| Duplicate sale idempotency                                            | ✅     | RPC returns `duplicate: true` → treated as success                |
| Corrupt outbox payload                                                | ✅     | Marked `failed` with "Invalid payload", cycle continues           |
| Retryable error stops cycle with backoff                              | ✅     | Exponential backoff capped at 5 min                               |
| Permanent error marks failed & continues                              | ✅     | Item status `failed`, next item processed                         |
| Clock drift warning                                                   | ✅     | Stored in meta; shown on sales/sync pages                         |
| Last active owner protection                                          | ✅     | DB trigger + UI guard prevents demotion/deactivation              |
| Service worker precaching                                             | ✅     | Workbox injectManifest; 27 entries precached                      |
| Push notification flow                                                | ✅     | VAPID subscribe → `push_subscriptions` upsert                     |
| New version prompt with unfinished cart guard                         | ✅     | ConfirmDialog requires explicit confirm                           |

---

## 5. Tests

| Test File                                        | Tests   | Status          |
| ------------------------------------------------ | ------- | --------------- |
| `src/lib/money.test.ts`                          | 12      | ✅              |
| `src/features/sell/cartStore.test.ts`            | 11      | ✅              |
| `src/features/sell/receiptText.test.ts`          | 6       | ✅              |
| `src/features/inventory/openingCsv.test.ts`      | 7       | ✅              |
| `src/lib/quantity.test.ts`                       | 2       | ✅              |
| `src/features/customers/customerHelpers.test.ts` | 9       | ✅              |
| `src/features/shifts/shiftHelpers.test.ts`       | 3       | ✅              |
| `src/features/sales/salesHelpers.test.ts`        | 12      | ✅              |
| `src/features/alerts/alertHelpers.test.ts`       | 6       | ✅              |
| `src/features/alerts/push.test.ts`               | 18      | ✅              |
| `src/auth/RequireRole.test.tsx`                  | 6       | ✅              |
| `src/auth/profile.test.ts`                       | 2       | ✅              |
| `src/components/ConfirmDialog.test.tsx`          | 6       | ✅              |
| `src/components/numberPadLogic.test.ts`          | 7       | ✅              |
| `src/sync/outbox.test.ts`                        | 26      | ✅              |
| `src/sync/engine.test.ts`                        | 10      | ✅              |
| **Total**                                        | **143** | ✅ **All pass** |

---

## 6. Known Limitations / Non-Goals (PROMPT §12)

| Item                      | Status     | Notes                                                                                                                                              |
| ------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product images            | ⚠️ Partial | `image_url` column exists in schema; upload UI added (T-bonus). Supabase Storage bucket SQL in `supabase/storage.sql` (not yet applied to project) |
| M-Pesa STK Push           | ❌         | Stub only (`supabase/functions/mpesa/README.md`)                                                                                                   |
| Multi-branch              | ❌         | Not in scope                                                                                                                                       |
| Loyalty points            | ❌         | Not in scope                                                                                                                                       |
| Table service / KDS       | ❌         | Not in scope                                                                                                                                       |
| ESC/POS hardware printing | ❌         | Browser `window.print()` used instead                                                                                                              |
| Native apps               | ❌         | PWA only                                                                                                                                           |
| i18n                      | ❌         | English only                                                                                                                                       |

---

## 7. Conclusion

All 143 tests pass. Typecheck and lint are clean. The production build succeeds with PWA service worker generation. The app is feature-complete through T12 (app shell) plus the image upload bonus. Remaining work: T14 documentation (SETUP.md, DEPLOY.md, USER_GUIDE.md, QA_CHECKLIST.md, FINAL_REPORT.md).
