# ASSUMPTIONS

Decisions taken without asking (safest sensible default each).

1. **App name** — the product is called **Front Page Club** everywhere (UI, manifest, receipt default, `.env.example`). The DB's default `club_name` setting is `"My Club"` (schema untouched); the client falls back to `Front Page Club` until the owner saves settings, which writes `club_name = "Front Page Club"` to Supabase.
2. **Device clock drift** — the client always sends `sold_at` as the device's ISO time; after `create_sale` succeeds, if `sold_at` differs from sync time by more than 5 minutes a warning is stored in meta (`clock_drift_warning`) and shown in Sync Issues (engine side) — the server clamps future times as per schema.
3. **Discount note** — `create_sale` has no dedicated discount-note column; the payment sheet's required discount note is stored in the sale's `notes` field as `Discount: <note>` (combined with any other note). Discount is forced to 0 for cashiers client-side (server also ignores it).
4. **Round to cents** — inputs parsed half-up to 2 decimals; DB `numeric(12,2)` values converted with `toCents()`.
5. **Local receipt reference** — `TAB-XXXX-000123` (device id + 6-digit zero-padded counter stored in meta `sale_counter`). Renaming the device changes future references only.
6. **Cashier Sales history** — shows today's sales from `localSales` (Nairobi day) plus, when online, the cashier's own server sales for today that are not in the local table (e.g. made on another device).
7. **Available stock** — `stock_levels.quantity − this device's un-synced local sales` (failed-but-unsynced sales still count against local stock because the goods left the shelf). Negative is shown in red; sales are never blocked.
8. **Held carts / favourites / stocktake draft** — stored locally in Dexie `meta` (`held_carts`, `favourite_products`, `stocktake_draft`), not synced between devices.
9. **Settings keys added by the app** — `require_open_shift` (boolean) and `auto_lock_minutes` (number) are stored in the existing `settings` table as JSON values; `auto_lock_minutes = 0` disables the inactivity lock (default off).
10. **Receipt paper widths** — 58 mm = 32 characters, 80 mm = 42 characters for text receipts; print CSS uses monospace, no colours, width set per preference.
11. **Default low-stock threshold** — used to pre-fill the product form only; existing products keep their own `low_stock_threshold` (DB default 5).
12. **Push subscription** — `push_subscriptions` rows are upserted on `endpoint` with the logged-in user's id, browser subscription keys and user agent; owners/managers only see the enable button in Alerts.
13. **Notifications when offline / missing VAPID** — push enable is disabled with an explanation if `VITE_VAPID_PUBLIC_KEY` is missing or the browser is iOS Safari not installed as a PWA.
14. **M-Pesa** — manual confirmation code only (empty code → payment recorded `pending` by the DB function). No Daraja API calls; design notes live in `supabase/functions/mpesa/README.md`.
15. **Loyalty/receipt image/logo** — no image uploads in v1 (per non-goals); receipt shows the club name text only.
16. **Categories** — created inline from the product form via `categories` insert; product form can pick an existing category or type a new one. Categories cannot be deleted (no UI for delete).
17. **Stock list source** — the inventory list is computed from Dexie `products` + `categories` + `stockLevels` (the same data as `v_stock_overview`), giving identical status: untracked / out (≤0) / low (≤threshold) / ok.
18. **Online-only operations** — catalogue CRUD, restock/spoilage/stocktake/opening stock, voids, alerts acknowledge, customer edits, tabs history, shifts history (manager view), dashboard, staff, owner settings, audit log: require `navigator.onLine` and show "You're offline — this needs internet" without queueing.
19. **Offline queue types** — exactly `create_sale`, `open_shift`, `close_shift`, `add_customer`, `record_tab_payment`; all others are online-only.
20. **Dexie sync cursors** — `products` and `stock_levels` pulled incrementally with `updated_at >= cursor − 2 minutes` (offset-paged, ordered by `updated_at` then primary key) so rows sharing an `updated_at` page correctly and rows committing late with a slightly older timestamp are not missed; upserts are idempotent and the stored cursor only moves forward. Categories, customers, settings fully refreshed each pull.
21. **Auth session offline** — supabase-js persists the session in localStorage; cached profile (`userId, role, fullName, email, isActive, notifyLowStock`) in Dexie allows opening the app offline with the cached role; profile is refreshed when online and deactivation signs the user out immediately.
22. **Inactivity lock unlock** — requires internet to re-verify the password with Supabase (offline unlock fails with a clear message). Default off.
23. **Logout with unsynced sales** — blocked by a confirmation dialog; the user can export unsynced sales JSON first and then confirm.
24. **Vite PWA update** — `registerType: 'prompt'`; the app shows a "New version available — Reload" banner and never reloads automatically while `hasUnfinishedCart()` is true (cart lines or held carts exist).
25. **Dev-only UI page** — `/dev/ui` route is registered only when `import.meta.env.DEV` is true.
26. **Supabase env missing** — the app still boots with a placeholder client; the login screen shows a setup notice and Settings → About reports missing variables.
27. **CSV opening stock import** — columns `name, category, price, cost, opening_qty, threshold, barcode, unit, sku`; header row required; template downloadable from the wizard.
28. **Money display** — `KSh 1,250` (whole shillings) or `KSh 1,250.50` (when cents are non-zero), `en-KE` grouping.
29. **Build-time info** — `__APP_VERSION__` from `package.json` version and `__BUILD_TIME__` set at build config evaluation time; shown in Settings → About.
30. **Realtime alerts** — alerts are not mirrored in Dexie; the Alerts screen queries Supabase directly and refreshes on realtime events (with last-loaded cache for offline viewing).
31. **Tests** — Vitest + jsdom + fake-indexeddb; Supabase is mocked in sync/auth tests (no real network in tests).
32. **Windows dev environment** — old cmd/PowerShell: scripts use plain `npm` / `node`; npm scripts work in cmd and PowerShell.
33. **Alert delivery semantics** — `notify-owners` treats "no channel configured" and "no reachable recipient on a configured channel" as nothing-to-do (marked processed). A failed recipient query or any failed attempt with zero deliveries leaves `processed_at` NULL for the 5-minute sweep. Dead push subscriptions (404/410) are removed and not counted as failed. Sweep mode marks alerts older than 24h processed without sending.
34. **Payment mismatch visibility** — `payment_difference` is money collected minus the server total (signed, KES). The "Price mismatch" badge is shown only to managers/owners in Sales history and the receipt viewer; cashiers never see it. Local (not-yet-server-confirmed) sales show no mismatch because the server total/difference is authoritative.
35. **Dashboard mismatch card** — "Sales with mismatch" counts non-voided sales in the selected Nairobi date range whose `payment_difference` is non-zero, and shows the signed sum of those differences. Older cached dashboard payloads without the field show 0 until refreshed.
36. **Receipt API for mismatches** — `get_receipt` now returns `payment_difference`; existing databases must run `supabase/migrations/004_receipt_payment_difference.sql` (fresh installs get it from `schema.sql`).
37. **Brand assets** - the supplied logo powers the PWA icons, favicon, login screen and in-app header. The boot/loading splash recreates the supplied loading-screen artwork in HTML/CSS with the real logo and an animated amber-to-green bar, so it stays sharp and fits phones, tablets and desktops.
