# User Guide — Front Page Club POS

**Audience:** Cashiers, managers, and club owners using the till

---

## 1. Logging In

Open the app at your club's URL (or the installed PWA icon). Enter your email and password.

- **First time?** Your owner created your account. Use the email and password they set.
- **Forgot password?** Tap "Forgot password?" on the login screen to get a reset email.
- **Offline?** If you've logged in before, the app caches your session and you can keep working. New logins require internet.

---

## 2. The Screen Layout

### Phone (Portrait)

- **Top bar:** Club name, sync status (Online/Offline/syncing), user menu (profile, settings, logout)
- **Center:** The current screen (Sell, Stock, etc.)
- **Bottom tabs:** Sell, Sales, Stock, More

### Tablet / Desktop (≥1024px)

- **Left sidebar:** Full navigation
- **Top bar:** Club name, sync status, user menu
- **Center:** The current screen

---

## 3. Sell (Cashier's Main Screen)

### Making a Sale

1. Make sure a shift is open (go to **Shifts → Open shift** if required).
2. Tap a product tile to add 1 to the cart. Tap again to add another.
3. Search by name, SKU, or barcode using the search box. USB barcode scanners work automatically — scan and the item adds instantly.
4. Use category chips ("All", categories, "Favourites") to filter products.
5. Long-press a product tile to add to favourites.

### Cart

The cart slides up from the bottom when you have items:

- Tap **−** or **+** to adjust quantity
- Tap a line to open the quantity pad for precise entry
- Swipe a line away to remove it
- Tap **Clear cart** to start over (requires confirm)

### Payment

Tap **Charge** when the cart is ready:

- **Cash:** Enter amount or use quick buttons (exact, 100, 200, 500, 1000, 2000). Change due shows in large text.
- **M-Pesa:** Enter optional confirmation code and phone.
- **Card:** Enter amount.
- **Tab:** Select or create a customer. The amount goes on their tab.
- **Split payments:** Tap "Add payment" to use multiple methods (e.g., part cash, part M-Pesa).

### After Payment

The success screen shows:

- Receipt number and total
- Change due (cash only)
- Buttons: **Print**, **Share** (WhatsApp / copy text), **New sale**

---

## 4. Stock (Manager/Owner)

### Stock List

View all products with:

- Search by name, SKU, or barcode
- Filter: All, Low stock, Out of stock, Inactive
- Sort: Name, Quantity, Status
- Colour-coded badges: Green (OK), Amber (Low), Red (Out)

### Add Product

Tap **Add product**. Fill in:

- Name, category (pick or create new), unit, price
- Cost price (manager/owner only — cashiers never see this)
- Barcode, SKU, low-stock threshold
- Track stock toggle (uncheck for services)
- Product image (optional — upload photo)

### Restock

**Single:** Pick a product, enter quantity, optional note → Add stock  
**Bulk:** Add multiple lines (product + qty each), tap **Submit all** for per-line results

### Spoilage / Wastage

Pick a product, enter quantity lost, enter a required reason (≥3 chars) → Record spoilage. Stock decreases.

### Stock Count (Stocktake)

1. Type the physical counted quantity for each tracked product
2. Review the delta (difference from system) for each line
3. Tap **Submit count** — the system books adjustments automatically
4. Counts are saved as a draft on this device until you submit (survives refresh)

### Opening Stock (First-Time Setup)

Paste or upload a CSV with columns: `name,category,price,cost,opening_qty,threshold,barcode,unit,sku`
Only name, price, and opening_qty are required. Preview and fix errors before importing.

### Movement History

Tap **History** on any product row to see all stock movements (type, qty, reason, who, when).

---

## 5. Customers & Tabs

### Customer List

Search customers by name or phone. Tap a customer to view details.

### Customer Detail

- Phone, status (Active/Inactive)
- Outstanding tab balance (amount customer owes)
- Tab payment history (manager/owner)
- **Settle tab:** Enter amount, pick method (Cash/M-Pesa/Card), optional reference → Record payment
- **Edit / Deactivate:** Manager/owner only. Deactivated customers don't appear in lists but keep history.

### Selling on Tab

In the Sell payment sheet, choose **Tab** and pick a customer. The sale goes on their tab. Settle it later from the customer detail page.

---

## 6. Shifts (Cash-Up)

### Open Shift

1. Go to **Shifts**
2. Enter opening float (cash in till at start)
3. Tap **Open shift**

### Close Shift

1. Go to **Shifts**
2. Enter **counted cash** (the physical cash you counted)
3. Tap **Close shift**

The expected amount is **not shown before you submit** — this keeps cashiers honest. After submission, the variance (counted − expected) is shown once synced.

Managers/owners see all shifts across all staff with variances and notes.

---

## 7. Sales History

### Cashier

See today's sales made on this device. Each shows a sync badge:

- **Synced** — reached the server
- **Waiting** — queued, will sync when online
- **Failed** — needs attention (see Sync Issues)

Tap a sale to view/print/share the receipt.

### Manager/Owner

See any day, any cashier. Filter by date range, cashier, payment method, voided status. View totals (revenue, count, discounts, voided value).

### Void a Sale

1. Tap a sale → receipt viewer
2. Tap **Void sale** (manager/owner, online only)
3. Enter reason (≥3 chars) and confirm with "I understand this cannot be undone"
4. The sale shows a VOID badge with the reason

Sales can never be edited or deleted — only voided.

---

## 8. Alerts (Manager/Owner)

View low-stock and out-of-stock alerts:

- Each alert shows product, message ("Low: 4 left (reorder at 12)"), time
- Tap **Acknowledge** to clear (online only)
- Tap **Restock** to go straight to restocking that product
- Unacknowledged count shows on the nav bell/badge

### Push Notifications

1. Go to **Settings → Device**
2. Tap **Enable notifications on this device**
3. Toggle **Notify me about low stock**

On iPhone/iPad, you must "Add to Home Screen" first before enabling notifications.

---

## 9. Settings

### Club (Owner Only)

- Club name, receipt footer, default low-stock threshold
- Require open shift before selling (on/off)
- Auto-lock minutes (0 = off; after N idle minutes, re-enter password)

### Device (All Roles)

- Device ID (shown on offline receipts)
- Receipt paper width (58mm / 80mm)
- Sound on/off
- Theme (Dark / Light)
- **Sync now** — force push queued data to server
- **Export unsynced sales** — download JSON of sales not yet on server
- Link to Sync issues

### About

- App version, build time
- Environment status (Supabase configured, VAPID key present)

---

## 10. Offline Mode

The app works completely offline:

- Sales, restock, spoilage, stock counts, shift open/close, customer adds, tab payments — all save locally
- Sync indicator shows "Offline" and counts pending items
- When you reconnect, everything syncs automatically
- Data is stored on this device; install the PWA and don't clear browser data

---

## 11. Security

- Cashiers never see cost prices or profit
- Manager/owner actions (stock changes, product edits, voids, staff) require internet
- Sales can never be deleted — only voided with a reason
- The last active owner cannot be demoted or deactivated
- Your session locks after the auto-lock minutes (if set) — re-enter your password to unlock
