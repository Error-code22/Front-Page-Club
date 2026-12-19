# QA Checklist — Front Page Club POS

**Manual test script to walk through before release.**  
Test on a physical phone/tablet and in browser. Use airplane mode to test offline scenarios.

---

## A. Auth & Roles

- [ ] Log in as owner, manager, cashier — each sees correct role-specific menu items
- [ ] Cashier cannot access /staff, /audit, /settings club section
- [ ] Wrong password shows friendly error
- [ ] "Forgot password" sends reset email
- [ ] Session persists on refresh
- [ ] Auto-lock engages after configured minutes (if set > 0) and requires password to unlock

## B. Sell

- [ ] Add product by tapping tile (quantity increments)
- [ ] Search finds product by name/SKU/barcode
- [ ] USB barcode scanner adds item instantly on scan
- [ ] Category chips filter products; Favourites toggle works
- [ ] Out-of-stock items still sellable (warning only)
- [ ] Cart: adjust quantity, remove line, clear cart (confirm dialog)
- [ ] Hold/park cart (up to 5), restore later
- [ ] Payment: Cash with change due, M-Pesa, Card, Tab (requires customer)
- [ ] Split payments (cash + M-Pesa)
- [ ] Manager discount with note; cashier has no discount control
- [ ] Success screen: Print, Share, New sale all work
- [ ] Receipt text matches cart contents

## C. Offline Sell

- [ ] Enable airplane mode
- [ ] Make a sale — completes instantly (<300ms), no network
- [ ] Reconnect — sale syncs to server (sync badge goes from Waiting → Synced)
- [ ] Two devices sell last item offline → both sync; stock goes negative; manager sees red warning

## D. Inventory (Manager/Owner)

- [ ] Stock list search, filter, sort all work
- [ ] Add product with all fields; image upload shows on tile
- [ ] Edit product; prefill works
- [ ] Restock single + bulk; per-line results shown
- [ ] Spoilage with reason (≥3 chars required)
- [ ] Stocktake: type counts, preview delta, submit, draft survives refresh
- [ ] Opening stock CSV import: valid rows import, invalid rows show errors
- [ ] Movement history per product shows type/qty/reason/who/when

## E. Customers & Tabs

- [ ] Add customer (name + optional phone)
- [ ] Search customers by name/phone
- [ ] Customer detail shows balance and tab history
- [ ] Settle tab (cash/M-Pesa/Card)
- [ ] Sell on tab; settle later
- [ ] Manager edits/deactivates customer; cashier cannot

## F. Shifts

- [ ] Open shift with opening float
- [ ] Close shift: counted cash entered first; expected hidden until after submit
- [ ] Variance shown after sync (counted − expected)
- [ ] Manager sees all shifts with variances and notes
- [ ] Open/close works offline, syncs when online

## G. Sales History

- [ ] Cashier sees today's sales with sync badges
- [ ] Manager sees any date range, filters by cashier/method/void
- [ ] Totals (revenue, count, discounts, voided) correct
- [ ] Void sale: reason + double confirm; VOID badge shows
- [ ] Receipt viewer: Print and Share work

## H. Alerts (Manager/Owner)

- [ ] Low-stock and out-of-stock alerts listed
- [ ] Acknowledge clears alert
- [ ] Restock shortcut link works
- [ ] Unacknowledged count badge on nav
- [ ] Realtime: new alert appears without refresh

## I. Push Notifications

- [ ] Enable notifications button works (when VAPID key configured)
- [ ] iOS "Add to Home Screen first" message shows when not installed
- [ ] Denied permission state shows message
- [ ] "Notify me about low stock" toggle saves

## J. Dashboard (Manager/Owner)

- [ ] Revenue, #Sales, Avg sale, Voids, Discounts cards correct
- [ ] Cash/M-Pesa/Card/Tab split matches sales
- [ ] Charts render (revenue by day, by method, top 10 products)
- [ ] Low/out stock panel with restock links
- [ ] Shift variances table
- [ ] Staff performance and voids by user
- [ ] CSV export downloads files
- [ ] Offline shows last loaded data with banner

## K. Sync Issues

- [ ] Outbox queue shows pending/failed items
- [ ] Retry failed item; item moves back to pending
- [ ] Dismiss failed item (manager/owner)
- [ ] Sync now processes queue
- [ ] Export unsynced sales downloads JSON
- [ ] Cashier sees only their own items; manager sees all

## L. App Shell

- [ ] Bottom tabs (mobile) and sidebar (desktop) navigate correctly
- [ ] Top bar shows club name, sync status, user menu
- [ ] Logout with unsynced sales shows confirm dialog
- [ ] New version prompt shows; reload works
- [ ] Install PWA prompt shows; install works
- [ ] Storage warning shows if persistent storage not granted

---

## 12. Bug Triage

If any check fails:

1. Note the error message and steps to reproduce
2. Check browser console for errors
3. Check Supabase dashboard for RLS/API errors
4. Fix and re-run the specific check
