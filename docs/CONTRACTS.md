# CONTRACTS — Front Page Club POS (frozen in Phase 0)

Source of truth for the database is `supabase/schema.sql`. Source of truth for shared types is
`src/types/db.ts` + `src/types/domain.ts`. Source of truth for foundation code is `src/lib/*` and
`src/db/*`. **Subagents must not edit files outside their ownership.** If a contract change is
needed, report it to the orchestrator.

App name: **Front Page Club** (never "Club POS" or "My Club" in UI copy).
Currency: KES (integer cents on the client). Timezone: Africa/Nairobi. Language: English.

---

## 1. Golden rules for every module

1. UI reads **only from Dexie** (`useLiveQuery` / hooks in `src/db/hooks.ts`). Network code only moves
   data between Dexie and Supabase.
2. Sales are created **only** via `enqueueCreateSale()` → outbox `create_sale` → RPC `create_sale`.
   There is **no edit/delete sale** anywhere. Voids only via RPC `void_sale` (manager/owner, online).
3. Never send prices in a sale payload. Never show cost/profit to cashiers (never query `product_costs`
   unless role is manager/owner; never render it for cashiers).
4. Stock changes only through RPCs: `add_stock_movement` (opening/restock/spoilage/adjustment),
   `stocktake_count`, or `create_sale`/`void_sale`. Never write `stock_levels` or `stock_movements`
   from the client.
5. Low-stock alerts are created by the DB trigger only. The app only reads alerts, acknowledges them
   (`acknowledge_alert`), and manages push subscriptions.
6. Manager/owner actions that change stock, void sales, edit products/catalogue/settings/staff are
   **online-only**. If `!navigator.onLine` show a clear "You're offline — this needs internet"
   message and do not call the network.
7. Money: integer cents everywhere on the client (`toCents`, `fromCents`, `formatKES` from
   `@/lib/money`). Payloads/DB use KES major units via `fromCents()`.
8. Role checks in UI are UX only; RLS is the real security. Never put the service-role key in client.
9. Soft delete only: products/customers are deactivated (`is_active=false`), never deleted.
10. Tap targets ≥ 48px (`min-h-tap` / `min-w-tap` or h-12). Dark theme default, high contrast, big
    numerals (`.num` utility). No hover-only actions. Confirm destructive actions.
11. Strict TS, **no `any`**, no unused code, files < ~300 lines, no new npm dependencies.
12. **Windows shell**: plain npm/npx commands only (`npm run typecheck`, `npm run lint`,
    `npx vitest run <file>`, `npm run build`). Never use bash-only syntax like `&&` chains with env
    vars; separate commands if needed.
13. During a parallel wave, ignore typecheck/lint errors in files you do NOT own, but fix every error
    in your own files. Always run full `npm run typecheck && npm run lint` again at the end and
    report any remaining errors from other people's files.

### Role capability matrix

| Capability                                                               | cashier                  | manager                             | owner |
| ------------------------------------------------------------------------ | ------------------------ | ----------------------------------- | ----- |
| Sell (incl. hold carts, split payments, tab sale)                        | yes                      | yes                                 | yes   |
| Discount on a sale                                                       | no                       | yes                                 | yes   |
| Sales history                                                            | own / this device, today | any day, any cashier, filters, void | same  |
| Void sale                                                                | no                       | yes                                 | yes   |
| Stock list                                                               | read-only                | yes                                 | yes   |
| Product add/edit, restock, spoilage, stocktake, opening stock, movements | no                       | yes                                 | yes   |
| Customers list/add, settle tab                                           | yes                      | yes                                 | yes   |
| Customer edit / deactivate, tab history                                  | no                       | yes                                 | yes   |
| Shifts                                                                   | open/close own           | + all shifts/variances              | same  |
| Alerts list, acknowledge, push, reports, profit                          | no                       | yes                                 | yes   |
| Staff management, audit log, owner settings                              | no                       | no                                  | yes   |
| Device settings, Sync Issues, Sync now, export unsynced                  | yes                      | yes                                 | yes   |

### Routes (wired by T12 in `src/routes.tsx`)

| Path                   | Component (export from)                        | Roles                       |
| ---------------------- | ---------------------------------------------- | --------------------------- |
| `/login`               | `LoginPage` from `@/auth`                      | public                      |
| `/reset-password`      | `ResetPasswordPage` from `@/auth`              | public                      |
| `/`                    | `SellPage` from `@/features/sell`              | all signed-in               |
| `/sales`               | `SalesPage` from `@/features/sales`            | all                         |
| `/stock`               | `InventoryPage` from `@/features/inventory`    | all (read-only for cashier) |
| `/stock/new`           | `ProductFormPage` from `@/features/inventory`  | manager, owner              |
| `/stock/:id/edit`      | `ProductFormPage` from `@/features/inventory`  | manager, owner              |
| `/stock/restock`       | `RestockPage` from `@/features/inventory`      | manager, owner              |
| `/stock/spoilage`      | `SpoilagePage` from `@/features/inventory`     | manager, owner              |
| `/stock/count`         | `StocktakePage` from `@/features/inventory`    | manager, owner              |
| `/stock/opening`       | `OpeningStockPage` from `@/features/inventory` | manager, owner              |
| `/stock/:id/movements` | `MovementsPage` from `@/features/inventory`    | manager, owner              |
| `/customers`           | `CustomersPage` from `@/features/customers`    | all                         |
| `/shifts`              | `ShiftsPage` from `@/features/shifts`          | all                         |
| `/alerts`              | `AlertsPage` from `@/features/alerts`          | manager, owner              |
| `/dashboard`           | `DashboardPage` from `@/features/dashboard`    | manager, owner              |
| `/staff`               | `StaffPage` from `@/features/staff`            | owner                       |
| `/settings`            | `SettingsPage` from `@/features/settings`      | all                         |
| `/sync`                | `SyncIssuesPage` from `@/features/settings`    | all                         |
| `/audit`               | `AuditLogPage` from `@/features/settings`      | owner                       |
| `/more`                | `MorePage` (T12 shell)                         | all                         |
| `/dev/ui`              | `UiPage` from `@/dev/UiPage`                   | dev only                    |

Feature pages render their own `<PageHeader>`/title inside the shell's content area; they must NOT
render their own top bar, bottom nav or side nav (the app shell owns those).

---

## 2. Foundation (written in Phase 0 — READ ONLY for subagents)

### `@/lib/env`

```ts
export const APP_NAME: string; // "Front Page Club"
export const env: {
  appName: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  vapidPublicKey: string;
  isSupabaseConfigured: boolean;
  hasVapidKey: boolean;
  isDev: boolean;
  mode: string;
  appVersion: string;
  buildTime: string;
};
```

### `@/lib/supabase`

```ts
export const supabase: SupabaseClient; // anon key only, session persisted
```

### `@/lib/money`

```ts
export function toCents(value: number | string | null | undefined): number;
export function fromCents(cents: number): number;
export function formatKES(cents: number, opts?: { symbol?: boolean }): string; // "KSh 1,250.50"
export function formatCentsPlain(cents: number): string; // "1,250.50"
export function sumCents(values: readonly number[]): number;
export function lineTotalCents(unitPriceCents: number, quantity: number): number;
export function computeSubtotalCents(
  lines: readonly { unitPriceCents: number; quantity: number }[],
): number;
export function computeDiscountCents(subtotalCents: number, discountCents: number): number;
export function computeTotalCents(subtotalCents: number, discountCents: number): number;
export function paymentsTotalCents(payments: readonly { amountCents: number }[]): number;
export function remainderCents(
  totalCents: number,
  payments: readonly { amountCents: number }[],
): number;
export function changeDueCents(totalCents: number, tenderedCents: number): number;
export function parseAmountToCents(input: string): number | null;
export function centsToInput(cents: number): string;
```

### `@/lib/ids`

```ts
export const DEVICE_ID_PATTERN: RegExp;
export function uuid(): string;
export function randomDeviceId(prefix?: string): string; // "TAB-7K2F"
export function sanitizeDeviceId(raw: string): string;
export function isValidDeviceId(raw: string): boolean;
export function formatLocalRef(deviceId: string, counter: number, pad?: number): string; // "TAB-7K2F-000123"
```

### `@/lib/errors`

```ts
export class AppError extends Error {
  readonly code: AppErrorCode;
  constructor(message: string, code?: AppErrorCode);
}
export const TIMEOUT_ERROR_MESSAGE: string;
export const NETWORK_ERROR_MESSAGE: string;
export function withTimeout<T>(promise: PromiseLike<T>, ms?: number, message?: string): Promise<T>;
export function errorMessage(error: unknown): string;
export function isNetworkError(error: unknown): boolean;
export function isRetryableError(error: unknown): boolean;
export function friendlyError(error: unknown, role?: UserRole | null): string;
export function validatePassword(password: string): string | null;
```

### `@/lib/time`

```ts
export const TIMEZONE = 'Africa/Nairobi';
export function nowIso(): string;
export function toNairobiDateString(input?: Date | string | number): string; // YYYY-MM-DD
export function todayNairobi(now?: Date | number): string;
export function addDaysNairobi(dateStr: string, days: number): string;
export function nairobiDayRange(dateStr: string): { fromIso: string; toIso: string }; // [from, to)
export function nairobiRange(
  startDate: string,
  endDate: string,
): { fromIso: string; toIso: string };
export function formatTimeNairobi(iso: string | Date | null | undefined): string;
export function formatDateNairobi(iso: string | Date | null | undefined): string;
export function formatShortDateNairobi(iso: string | Date | null | undefined): string;
export function formatWeekdayNairobi(iso: string | Date | null | undefined): string;
export function formatDateTimeNairobi(iso: string | Date | null | undefined): string;
export function timeAgo(iso: string | null | undefined, now?: number): string;
export function minutesBetween(aIso: string, bIso?: string | number): number;
export function clockDriftWarning(soldAtIso: string, now?: number): string | null;
export function formatDayLabel(day: string): string;
export function nairobiLocalInputToIso(value: string): string | null;
```

### `@/lib/preferences`

```ts
export const PREF_KEYS = {
  paperWidth: 'pref_paper_width',
  soundEnabled: 'pref_sound_enabled',
  theme: 'pref_theme',
};
export const DEFAULT_DEVICE_PREFERENCES: DevicePreferences; // { receiptPaperWidth: '58', soundEnabled: true, theme: 'dark' }
export async function getDevicePreferences(): Promise<DevicePreferences>;
export async function setDevicePreference<K extends keyof DevicePreferences>(
  key: K,
  value: DevicePreferences[K],
): Promise<void>;
export function applyTheme(theme: 'dark' | 'light'): void;
```

### `@/db/dexie`

```ts
export class ClubDb extends Dexie {
  products: Table<ProductRow, string>;
  categories: Table<CategoryRow, string>;
  stockLevels: Table<StockLevelRow, string>;
  customers: Table<CustomerRow, string>;
  settings: Table<SettingRow, string>;
  outbox: Table<OutboxItem, string>;
  localSales: Table<LocalSale, string>;
  meta: Table<MetaRow, string>;
}
export const db: ClubDb;
```

### `@/db/meta`

```ts
export const META = {
  deviceId: 'device_id',
  saleCounter: 'sale_counter',
  cachedProfile: 'cached_profile',
  openShift: 'open_shift',
  lastSyncAt: 'last_sync_at',
  lastPullAt: 'last_pull_at',
  cursorProducts: 'cursor_products',
  cursorStockLevels: 'cursor_stock_levels',
  clockDrift: 'clock_drift_warning',
  closeShiftResultPrefix: 'close_shift_result:',
  lastAuthAt: 'last_auth_at',
  dashboardCachePrefix: 'dashboard_cache:',
};
export function closeShiftResultKey(shiftId: string): string; // `close_shift_result:${id}`
export function dashboardCacheKey(cacheKey: string): string;
export async function getMeta<T>(key: string, fallback: T): Promise<T>;
export async function setMeta<T>(key: string, value: T): Promise<void>;
export async function deleteMeta(key: string): Promise<void>;
export async function getDeviceId(): Promise<string>;
export async function getCachedProfile(): Promise<CachedProfile | null>;
export async function setCachedProfile(profile: CachedProfile | null): Promise<void>;
```

### `@/db/settings`

```ts
export const SETTING_KEYS = {
  clubName: 'club_name',
  currency: 'currency',
  timezone: 'timezone',
  receiptFooter: 'receipt_footer',
  defaultLowStockThreshold: 'default_low_stock_threshold',
  requireOpenShift: 'require_open_shift',
  autoLockMinutes: 'auto_lock_minutes',
};
export type SettingKey = (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS];
export const DEFAULT_SETTINGS: AppSettings; // clubName "Front Page Club", footer "Thank you, come again!", threshold 5, requireOpenShift false, autoLockMinutes 0
export function settingsRowsToAppSettings(rows: readonly SettingRow[]): AppSettings;
export function appSettingsToRows(
  patch: Partial<AppSettings>,
): { key: SettingKey; value: JsonValue }[];
export async function writeSettingLocal(key: SettingKey, value: JsonValue): Promise<void>;
```

### `@/db/stock`

```ts
export function pendingQtyByProduct(sales: readonly LocalSale[]): Record<string, number>;
export function availableQty(stockQty: number, pendingQty: number): number;
export function computeAvailableStock(
  stockLevels: readonly Pick<StockLevelRow, 'product_id' | 'quantity'>[],
  sales: readonly LocalSale[],
): Record<string, number>;
```

### `@/db/hooks` (reactive, read-only)

```ts
export function useProducts(): ProductRow[] | undefined;
export function useCategories(): CategoryRow[] | undefined;
export function useStockLevels(): StockLevelRow[] | undefined;
export function useCustomers(): CustomerRow[] | undefined;
export function useLocalSales(): LocalSale[] | undefined;
export function useOutboxItems(): OutboxItem[] | undefined;
export function useSettingsRows(): SettingRow[] | undefined;
export function useSettings(): AppSettings;
export function useDevicePreferences(): DevicePreferences;
export function useDeviceId(): string | null;
export function useOpenShift(): OpenShiftMeta | null;
export function useMetaValue<T>(key: string): T | undefined;
export function useAvailableStock(): Record<string, number>; // productId -> available qty
```

### `@/types/db` and `@/types/domain`

See the files. Every DB row/RPC/view has a type. Important domain types:
`CartLine`, `CartState`, `EMPTY_CART`, `HeldCart`, `PaymentDraft`, `CreateSaleInput`, `OutboxType`,
`OutboxItem`, `OpenShiftPayload`, `CloseShiftPayload`, `AddCustomerPayload`, `RecordTabPaymentPayload`,
`LocalSale`, `OpenShiftMeta`, `CloseShiftResultMeta`, `ReceiptLine`, `ReceiptPayment`, `ReceiptData`,
`PaperWidth`, `CachedProfile`, `AuthContextValue`, `AppSettings`, `DevicePreferences`, `SyncStatus`,
`SyncNowResult`, `MetaRow`.

Conventions:

- `CartLine.unitPriceCents`, `PaymentDraft.amountCents`, `PaymentDraft.tenderedCents` are cents.
- `CreateSalePayload` fields (`discount`, `payments[].amount`, `tendered`) are KES major units.
- Settings `value` in DB is JSON: `club_name` string, `default_low_stock_threshold` number,
  `require_open_shift` boolean, `auto_lock_minutes` number.
- Push subscription columns: `endpoint, p256dh, auth_key, user_agent`.

---

## 3. UI kit contract — T1 owns `src/components/**` (+ `src/dev/UiPage.tsx`)

Barrel `src/components/index.ts` MUST export every component below. Use React 18 + `React.ReactNode`
etc. All components use Tailwind semantic tokens (`bg-surface`, `text-fg`, `text-muted`, `border-border`,
`bg-brand text-brand-fg`, `text-danger`, `bg-success`, etc. — see `tailwind.config.ts`,
`src/index.css`). Do NOT create `src/components/layout/**` (owned by T12 later).

```ts
// Button.tsx
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success'; // default 'primary'
  size?: 'sm' | 'md' | 'lg'; // md min-h-tap (48px); sm 40px; lg 56px
  loading?: boolean;
  fullWidth?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}
export function Button(props: ButtonProps): React.ReactElement;

// IconButton.tsx  (extends button attrs; `label` is required and sets aria-label)
export interface IconButtonProps extends Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'children'
> {
  label: string;
  icon: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg'; // min 48x48 for md/lg, 40x40 sm
}
export function IconButton(props: IconButtonProps): React.ReactElement;

// Sheet.tsx — bottom sheet on mobile, centered panel on >=sm; closes on Escape/backdrop
export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg'; // default 'md'
  fullHeight?: boolean;
}
export function Sheet(props: SheetProps): React.ReactElement | null;

// Modal.tsx — centered dialog (same props as Sheet, fixed max-widths)
export interface ModalProps extends SheetProps {}
export function Modal(props: ModalProps): React.ReactElement | null;

// Toast.tsx — ToastProvider + useToast. Toasts auto-dismiss, stack bottom-center above nav, role=status.
export type ToastVariant = 'info' | 'success' | 'error' | 'warning';
export interface ToastApi {
  show(message: string, variant?: ToastVariant, durationMs?: number): void;
  success(message: string): void;
  error(message: string): void;
  info(message: string): void;
  warning(message: string): void;
}
export function ToastProvider(props: { children: React.ReactNode }): React.ReactElement;
export function useToast(): ToastApi; // throws if used outside ToastProvider

// NumberPad.tsx — big buttons 1-9, 0, 00, ⌫, C; `value` is a digit/decimal string e.g. "1250.50"
export interface NumberPadProps {
  value: string;
  onChange: (next: string) => void;
  allowDecimal?: boolean; // default true
  maxLength?: number; // default 12
  className?: string;
  onEnter?: () => void; // optional confirm key handled by parent, not rendered
}
export function NumberPad(props: NumberPadProps): React.ReactElement;

// SearchBox.tsx
export interface SearchBoxProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  'aria-label'?: string;
}
export function SearchBox(props: SearchBoxProps): React.ReactElement;

// Badge.tsx
export interface BadgeProps {
  children: React.ReactNode;
  color?: 'gray' | 'green' | 'amber' | 'red' | 'blue' | 'purple' | 'brand'; // default 'gray'
  size?: 'sm' | 'md';
  className?: string;
}
export function Badge(props: BadgeProps): React.ReactElement;

// EmptyState.tsx
export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}
export function EmptyState(props: EmptyStateProps): React.ReactElement;

// Skeleton.tsx
export function Skeleton(props: { className?: string }): React.ReactElement; // animate-pulse rounded bg-surface-2
export function SkeletonRows(props: { count?: number; className?: string }): React.ReactElement;

// ConfirmDialog.tsx — destructive confirm with typed/explicit step
export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string; // default "Confirm"
  cancelLabel?: string; // default "Cancel"
  destructive?: boolean; // default false (red confirm button)
  requireExplicit?: boolean; // user must tick "I understand" checkbox before confirm enabled
  requireTypedText?: string; // user must type this exact text before confirm enabled
  loading?: boolean;
}
export function ConfirmDialog(props: ConfirmDialogProps): React.ReactElement | null;

// OfflineBadge.tsx — pill showing Online / Offline from navigator.onLine + online/offline events
export function OfflineBadge(props: { className?: string }): React.ReactElement;

// PageHeader.tsx — page title row (title, optional subtitle, optional back link, actions slot)
export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  backTo?: string;
  actions?: React.ReactNode;
  className?: string;
}
export function PageHeader(props: PageHeaderProps): React.ReactElement;

// Spinner? NOT provided. Use Skeleton or Button loading.
```

Also T1 creates `src/dev/UiPage.tsx` exporting `function UiPage(): React.ReactElement` that renders all
components for visual checking. T1 may only extend `tailwind.config.ts` theme tokens (keep all existing
tokens/colors intact).

---

## 4. Sync engine contract — T2 owns `src/sync/**`

Must keep `src/sync/index.ts` as the barrel for cross-feature imports:

```ts
// ---- from '@/sync' (barrel) ----
export {
  enqueueCreateSale,
  enqueueOpenShift,
  enqueueCloseShift,
  enqueueAddCustomer,
  enqueueRecordTabPayment,
  retryOutboxItem,
  dismissOutboxItem,
  exportUnsyncedSales,
  OUTBOX_CHANGED_EVENT,
} from './outbox';
export type { CreateSaleEnqueueResult } from './outbox';
export { startSync, stopSync, syncNow, processOutboxOnce } from './engine';
export { pullAll } from './pull';
export { useSyncStatus, useClockDriftWarning } from './status';
export {
  startRealtime,
  stopRealtime,
  useRealtimeEvent,
  ALERT_EVENT,
  DATA_CHANGED_EVENT,
} from './realtime';
export { classifyError, backoffDelayMs } from './engine';
```

### Outbox enqueue API (`src/sync/outbox.ts`)

```ts
export const OUTBOX_CHANGED_EVENT = 'fpc:outbox-changed';

export interface CreateSaleEnqueueResult {
  sale: LocalSale;
  outboxItem: OutboxItem;
}

/**
 * One Dexie transaction: writes the LocalSale + outbox item 'create_sale', increments
 * `sale_counter` in meta, exports the local receipt ref. NEVER awaits the network.
 * - Generates `id = uuid()`, `sold_at = new Date().toISOString()`, `device_id = getDeviceId()`,
 *   `local_ref = formatLocalRef(deviceId, counter)`.
 * - discount: only applied if `input.cashierRole` is 'owner'|'manager' (else forced 0);
 *   discount > 0 requires `input.notes` with >= 3 chars (discount note travels in `notes`).
 * - shift_id: input.shiftId ?? locally tracked open shift id ?? null.
 * - payments: amount > 0 each, sum(amountCents) MUST equal total (subtotal − discount); else
 *   throw new AppError('...', 'VALIDATION').
 * - Items: aggregated by product_id in payload (`items: [{ product_id, quantity }]`),
 *   payload lines keep original cart order. No prices in the payload.
 * - Payments payload: { method, amount: fromCents(amountCents) } plus
 *   cash: tendered: fromCents(tenderedCents) when tenderedCents != null;
 *   mpesa: reference when non-empty, mpesa_phone when non-empty.
 * - changeCents = sum over cash payments of max(0, tenderedCents − amountCents) (0 if no tendered).
 * - actorId = cached profile userId ?? null; cashierId/cashierName from cached profile.
 * - Outbox item: { id: uuid(), type: 'create_sale', payload, status: 'pending', attempts: 0,
 *   lastError: null, createdAt: soldAt, nextAttemptAt: soldAt, actorId }.
 * - Must dispatch `window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT))` after the transaction.
 */
export function enqueueCreateSale(input: CreateSaleInput): Promise<CreateSaleEnqueueResult>;

/** Creates shift id uuid(), stores meta open_shift = { id, openedAt, openingFloatCents } and queues 'open_shift'. Returns the shift id. */
export function enqueueOpenShift(openingFloatCents: number): Promise<string>;

/** Removes meta open_shift, queues 'close_shift' { shift_id, counted_cash_cents, notes }. */
export function enqueueCloseShift(
  shiftId: string,
  countedCashCents: number,
  notes: string | null,
): Promise<void>;

/** Creates CustomerRow { id: uuid(), name, phone, notes: null, is_active: true, created_at } in Dexie + queues 'add_customer'. Returns the row. */
export function enqueueAddCustomer(name: string, phone: string | null): Promise<CustomerRow>;

/** Queues 'record_tab_payment' { customer_id, amount_cents, method, reference, created_at }. */
export function enqueueRecordTabPayment(input: {
  customerId: string;
  amountCents: number;
  method: 'cash' | 'mpesa' | 'card';
  reference?: string | null;
}): Promise<void>;

/** Resets a failed/pending item to pending (attempts=0, nextAttemptAt=now, lastError=null). */
export function retryOutboxItem(id: string): Promise<void>;
/** Deletes a failed outbox item (manager/owner only in UI). */
export function dismissOutboxItem(id: string): Promise<void>;
/** Triggers a browser download of un-synced localSales (JSON). Returns number of sales exported. */
export function exportUnsyncedSales(): Promise<number>;
```

### Engine (`src/sync/engine.ts`)

```ts
export type ErrorClass = 'retryable' | 'permanent';
export function classifyError(error: unknown): { kind: ErrorClass; message: string };
// Retryable: network/timeout/5xx/408/429/401-after-failed-refresh (use isRetryableError from @/lib/errors).
// Permanent: everything else (business/Postgres exceptions, 4xx). Applies to Supabase `{ error }` results too.
export function backoffDelayMs(attempts: number, random?: () => number): number;
// Exponential with jitter, capped at 300_000 ms (5 min). attempts >= 1.

/** Process FIFO outbox once. Never throws. Resets stale 'sending' → 'pending' at start. */
export function processOutboxOnce(): Promise<{
  processed: number;
  failed: number;
  stoppedByError: boolean;
}>;
export function startSync(): void; // idempotent: triggers listed in PROMPT §5.2(6) + periodic pull + realtime
export function stopSync(): void; // removes listeners/timers and stops realtime
export function syncNow(): Promise<SyncNowResult>;
```

Engine behaviour (must match PROMPT §5.2 & §11):

- FIFO by `createdAt` asc (tie-break id). Only items `status = 'pending'` with `nextAttemptAt <= now`
  (and any stale `sending` reset to pending).
- Validate item payload with zod per type before sending; invalid/corrupt payload → permanent `failed`
  ("Invalid payload: ..."), continue with next item.
- Senders (timeout 15 s, `withTimeout`):
  - `create_sale`: `supabase.rpc('create_sale', { p_sale: payload })`, result validated with zod
    `{ id, receipt_no: number, total: number, status: string, duplicate: boolean }`.
  - `open_shift`: `rpc('open_shift', { p_id, p_opening_float: fromCents(opening_float_cents) })`.
  - `close_shift`: `rpc('close_shift', { p_shift_id, p_counted_cash: fromCents(counted_cash_cents), p_notes })`;
    on success store meta `closeShiftResultKey(shiftId)` = CloseShiftResultMeta (cents).
  - `add_customer`: `from('customers').insert({ id, name, phone })`; treat Postgres 23505 as success.
  - `record_tab_payment`: `rpc('record_tab_payment', { p_customer_id, p_amount: fromCents(amount_cents), p_method, p_reference })`.
- `duplicate: true` counts as success.
- On `create_sale` success: update localSales row `{ synced: true, failed: false, syncError: null,
serverReceiptNo, serverTotalCents: toCents(total) }`, delete outbox item; record clock drift via
  `clockDriftWarning(payload.sold_at)` → if non-null store in meta `META.clockDrift`, else clear it;
  then `await pullAll()` (ignore pull failures). On other success: delete outbox item.
- Retryable error: item `status: 'pending'`, `attempts+1`, `lastError` friendly message,
  `nextAttemptAt = now + backoffDelayMs(attempts)`; **stop the cycle** (`stoppedByError: true`).
- Permanent error: item `status: 'failed'`, `lastError` message (use `friendlyError` only for display;
  store raw `errorMessage(error)` or the friendly mapping — must be understandable to a manager),
  update matching localSales `{ failed: true, syncError: lastError }` for create_sale; **continue**.
- Guard against concurrent cycles (mutex/flag). At end of a cycle that processed anything set meta
  `META.lastSyncAt`. Dispatch an internal status-changed event so `useSyncStatus` updates.
- `startSync` triggers: on start (process + pull + realtime), window `online`, `visibilitychange`
  visible, `OUTBOX_CHANGED_EVENT` (immediate process attempt, debounced ~50ms), 30 s interval while
  online and outbox non-empty, pull every 60 s while online and visible. No-op when offline.
- All network calls silently skipped/failed while offline (never throw to callers).

### Pull (`src/sync/pull.ts`)

```ts
export async function pullAll(): Promise<void>;
```

- If offline or no Supabase session → return silently.
- Incremental with cursors in meta (`META.cursorProducts`, `META.cursorStockLevels`): fetch rows with
  `updated_at > cursor` ordered by `updated_at` asc (page 1000, loop while page full), upsert into
  Dexie `products` / `stockLevels` in a transaction, save max `updated_at` cursor.
- Full refresh for `categories` (all, upsert + delete local rows not on server), `customers` (all,
  upsert + delete missing — they're soft-deleted so inactive rows still exist), `settings` (all rows
  → replace Dexie settings). Each table fetch has a 15 s timeout (withTimeout) and must not throw
  out of `pullAll` on network failure (best-effort; partial success is fine, keep cursors correct).
- Store `META.lastPullAt = nowIso()` on success.

### Realtime (`src/sync/realtime.ts`)

```ts
export const ALERT_EVENT = 'fpc:alert'; // detail: AlertRow
export const DATA_CHANGED_EVENT = 'fpc:data-changed'; // detail: { table: 'stock_levels' | 'products' | 'alerts' }
export function startRealtime(): void; // idempotent; subscribes when online + session
export function stopRealtime(): void; // removes all channels (logout)
export function useRealtimeEvent<T>(event: string, handler: (detail: T) => void): void; // stable listener hook
```

- Subscribe to postgres_changes on `stock_levels`, `products` (all roles) → debounce pullAll() (~500ms)
  and dispatch `DATA_CHANGED_EVENT`. For manager/owner also `alerts` INSERT → dispatch `ALERT_EVENT`
  with the new row and `DATA_CHANGED_EVENT`.
- Clean up on logout (`stopSync`), reconnect on window `online`.

### Status (`src/sync/status.ts`)

```ts
export function useSyncStatus(): SyncStatus; // live from Dexie + navigator.onLine + engine events
export function useClockDriftWarning(): string | null; // live meta META.clockDrift
```

`unsyncedSalesCount` = localSales where `synced === false`. `pendingCount` = outbox items with status
'pending' or 'sending'. `failedCount` = outbox items with status 'failed'.

### Tests required for T2 (`src/sync/*.test.ts`, use `fake-indexeddb`, mock `@/lib/supabase`)

- error classification (network, timeout, 500, 401/PGRST301 retryable; validation/business/P0001 4xx permanent);
- backoff exponential + cap 5 min + jitter bounds;
- engine FIFO ordering, retryable stops the cycle and backs off, permanent marks failed & continues,
  `duplicate: true` treated as success, create_sale updates localSale synced + server receipt/total,
  corrupt payload marked failed without crashing, idempotent retry after simulated timeout sends same sale id;
- outbox `enqueueCreateSale`: writes localSale + outbox in one go, localRef counter increments, payments
  mismatch throws AppError, cashier discount stripped;
- pullAll cursor logic with mocked supabase (maybe minimal);
- available stock calc (`src/db/stock.ts` already exists — T2 adds a test if desired, not mandatory).

---

## 5. Auth contract — T3 owns `src/auth/**`

Barrel `src/auth/index.ts` exports:

```ts
export { AuthProvider } from './AuthProvider';
export { useAuth } from './useAuth'; // returns AuthContextValue
export { RequireRole } from './RequireRole';
export { LoginPage } from './LoginPage';
export { ResetPasswordPage } from './ResetPasswordPage';
export { LockScreen } from './LockScreen';
```

- `AuthProvider({ children })`: initialise from `supabase.auth.getSession()`; load profile from
  `profiles` table (select id, full_name, email, phone, role, is_active, notify_low_stock); cache
  `CachedProfile` via `setCachedProfile` + meta `last_auth_at`. Offline with stored session + cached
  profile → sign in with cached role. On `is_active=false` → sign out + set `notice` "Your account has
  been deactivated. Please contact the owner." On login/refresh: call `startSync()`; on sign-out:
  `stopSync()` + `setCachedProfile(null)`. Listen to `onAuthStateChange` and window `online` (refresh
  profile; apply role changes / deactivation immediately). `signOut()` calls `stopSync()`, clears
  cached profile and `supabase.auth.signOut()`.
- Inactivity lock: read `autoLockMinutes` from `useSettings()`; if > 0 and signed in, track activity
  (pointerdown/keydown/touchstart) and set `locked=true` after N idle minutes. `unlock(password)`
  re-verifies via `supabase.auth.signInWithPassword({ email: profile.email, password })`; offline →
  `{ ok: false, error: 'Connect to the internet to unlock.' }`. `LockScreen` renders a full-screen
  overlay with password input + Unlock button using `useAuth().unlock`.
- `RequireRole({ roles, children }: { roles: UserRole[]; children: React.ReactNode })`: loading →
  skeleton/splash; signed_out → `<Navigate to="/login" replace state={{ from: location.pathname }} />`;
  role not allowed → friendly "You don't have access to this page" with link to `/`.
- `LoginPage`: email + password form, friendly errors (`friendlyError`), no sign-up link; "Forgot
  password?" → sends reset email (`supabase.auth.resetPasswordForEmail(email, { redirectTo:
window.location.origin + '/reset-password' })`) with a toast/notice; shows `notice` banner from
  auth context; shows an offline note if `!navigator.onLine` (can't log in offline unless a cached
  session exists); if already signed in → `<Navigate to={location.state?.from ?? '/'} replace />`.
  Include a small first-run note: "Owner account? Create it in Supabase (Authentication → Users)."
- `ResetPasswordPage`: handles Supabase recovery link (session arrives via `detectSessionInUrl`);
  lets the user set a new password (`supabase.auth.updateUser({ password })`), then navigates to `/`.
  If no recovery session, show a form to request the reset email.
- Use `withTimeout` (15s) around auth/network calls. No `any`.
- Tests: `RequireRole` role guards (signed out redirect, wrong role blocked, allowed renders) with a
  mocked auth context (export the context or allow `useAuth` mock via `vi.mock`).

---

## 6. Edge functions contract — T4 owns `supabase/functions/**`

Files:

- `supabase/functions/_shared/cors.ts`: `corsHeaders` (allows `authorization, x-client-info, apikey,
content-type, x-webhook-secret`) + `jsonResponse(body, status)` + `handleOptions(req)`.
- `supabase/functions/_shared/supabase.ts`: `createAdminClient()` using
  `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (Deno.env) with `@supabase/supabase-js` v2
  (`jsr:@supabase/supabase-js@2` or `npm:@supabase/supabase-js@2`), auth persistSession false.
- `supabase/functions/_shared/auth.ts`: `requireOwner(req, admin): Promise<{ id: string } | Response>`
  — read `Authorization: Bearer <jwt>`, call `supabase.auth.getUser(jwt)` with anon client or admin
  `auth.getUser(jwt)`, then select profile (`role, is_active`) and reject unless active owner (401/403).
- `supabase/functions/notify-owners/index.ts` — PROMPT §7.1 exactly:
  - Webhook mode: header `x-webhook-secret` must equal `WEBHOOK_SECRET` (401 otherwise); body
    `{ type:'INSERT', table:'alerts', record:{ id, ... } }` → process `record.id`.
  - Sweep mode: body `{ mode: 'sweep' }` (also requires the secret header) → all alerts where
    `processed_at is null`.
  - For each alert id: load alert + product (name, unit). If `processed_at` already set → skip (200).
    Recipients: profiles where `role in ('owner','manager')`, `is_active`, `notify_low_stock`.
    Message: `LOW STOCK: <name> — <qty> left (reorder at <threshold>)` or
    `OUT OF STOCK: <name> — <qty> left`. Push payload includes `url: '/alerts'`, `tag: 'alert-<id>'`.
    Channels, each skipped silently if env missing:
    1. Web Push `npm:web-push` (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT) to
       `push_subscriptions` rows of recipients; delete subscriptions that return 404/410.
    2. Email via Resend HTTP API (`RESEND_API_KEY`, `NOTIFY_FROM_EMAIL`) to recipient emails.
    3. SMS via Africa's Talking HTTP API (`AT_USERNAME`, `AT_API_KEY`, optional `AT_SENDER_ID`) to
       recipients with a phone; normalise Kenyan numbers to `+2547XXXXXXXX` / `+2541XXXXXXXX`
       (0700… → +254700…, 2547… → +2547…, +2547… unchanged).
  - After attempting delivery set `processed_at = now()` even if some channels failed; log failures
    without PII/secrets.
  - CORS + OPTIONS; clear JSON errors + status codes; never log secrets.
- `supabase/functions/create-staff/index.ts` — PROMPT §7.2 exactly: POST JSON `{ email, password,
full_name, phone?, role }`; validate email format, password ≥ 8 chars, role ∈ owner|manager|cashier,
  full_name non-empty; caller must be active owner; `auth.admin.createUser({ email, password,
email_confirm: true, user_metadata: { full_name } })`; handle already-exists (409 with friendly
  message); upsert/update the profile row with role, phone, full_name; return `{ id }` (201).
- `supabase/functions/mpesa/README.md` — STUB ONLY (design notes: Daraja STK Push request
  `/mpesa/stkpush/v1/processrequest`, callback updating `payments.status` via
  `mpesa_checkout_request_id`, UI flow pending → confirmed, env vars, sequence diagram in text).
  **No code files in `mpesa/` other than README.md.**
- `supabase/functions/README.md` — short reference: env vars/secrets per function, deploy commands.
- Deno code: TS strict-ish, `Deno.serve`, no `any`, no secrets logged. These files are NOT part of the
  Vite/tsc/eslint build (excluded) — do not modify root tsconfig/eslint.

---

## 7. Wave 2 feature contracts

### T5 `src/features/sell/**` (exports from `src/features/sell/index.ts`)

```ts
export { SellPage } from './SellPage';
export { hasUnfinishedCart } from './cartStore'; // true if cart has lines OR held carts exist
```

Other modules consumed by T8 (Wave 3) — keep these exact paths/exports:

```ts
// src/features/sell/Receipt.tsx
export interface ReceiptProps {
  data: ReceiptData;
  paperWidth?: PaperWidth;
} // default '58'
export function Receipt(props: ReceiptProps): React.ReactElement;
// Root element has class "receipt-print" + `receipt-58` or `receipt-80`; print CSS in ./receipt.css.

// src/features/sell/receiptText.ts
export function receiptToText(data: ReceiptData, paperWidth?: PaperWidth): string; // unit-tested

// src/features/sell/receiptData.ts
export interface ReceiptMappingContext {
  clubName: string;
  footer: string;
  cashierName?: string | null;
  localRef?: string | null;
}
export function localSaleToReceipt(sale: LocalSale, ctx: ReceiptMappingContext): ReceiptData;
export function serverReceiptToReceipt(
  result: ReceiptResult,
  ctx: ReceiptMappingContext,
): ReceiptData;
```

SellPage spec = PROMPT §6.2 in full. Key implementation notes:

- Cart state in `cartStore.ts` (custom store with `useSyncExternalStore`, or reducer/context — no new
  deps). Cart persists across navigation while the app is mounted (module-level store).
- Product tiles memoised (`React.memo`), `useDeferredValue` for search, 300+ products smooth.
- Available stock badge from `useAvailableStock()`: green ok / amber low (≤ low_stock_threshold) /
  red out or negative (show negative number in red as warning) / "—" untracked. Never block a sale
  for stock. Quantity limit sanity: max 99 per line without confirm (ConfirmDialog).
- Search: name/SKU/barcode; USB scanner types + Enter → exact barcode match adds 1 instantly; debounce
  identical scans within 150 ms (`useScanner` or in SearchBox handler).
- Category chips: "All", categories (sorted), "Favourites" (favourites = locally stored product ids in
  meta key `favourite_products`, toggled from a long-press/star on tile; optional but required by spec
  → implement simple star toggle on tile corner or long-press menu).
- Cart: bottom sheet / side panel; lines qty −/+, tap line opens QuantityPad; Clear cart with
  ConfirmDialog; Park/hold cart up to 5 held carts stored locally (meta key `held_carts`), restore.
- Payment sheet: Cash / M-Pesa / Card / Tab; Tab requires customer (pick from `useCustomers()` or
  quick-create via `enqueueAddCustomer`, stored locally); Cash: NumberPad + quick amounts (exact, 100,
  200, 500, 1000, 2000) and big change due; M-Pesa: optional confirmation code + optional phone;
  split payments (add another method for the remainder; each payment amount > 0, sum must equal total);
  manager/owner only discount (amount, cents) with required note (>= 3 chars) — cashier UI shows no
  discount control. On confirm call `enqueueCreateSale({...})` (never await network), clear cart, show
  success screen (receipt no., total, change) with Print, Share (Web Share API text with clipboard
  fallback), New sale.
- Receipt paper width & sound from `useDevicePreferences()`; settings `requireOpenShift`: if true and
  `useOpenShift()` is null → blocking state "Open shift to start selling" with link to `/shifts`.
- Sell route must not import recharts or dashboard code.
- Tests: cart totals (`cartStore` pure helpers or cart reducer), `receiptToText`.

### T6 `src/features/inventory/**` (exports from `src/features/inventory/index.ts`)

```ts
export { InventoryPage } from './InventoryPage'; // list: all roles; cashier read-only
export { ProductFormPage } from './ProductFormPage'; // /stock/new + /stock/:id/edit
export { RestockPage } from './RestockPage'; // single + bulk restock
export { SpoilagePage } from './SpoilagePage'; // quantity + required reason
export { StocktakePage } from './StocktakePage'; // counted numbers, preview, submit, save in progress locally
export { OpeningStockPage } from './OpeningStockPage'; // CSV paste/upload + preview + create products + opening movements
export { MovementsPage } from './MovementsPage'; // /stock/:id/movements history (online)
```

- List from Dexie `useProducts`, `useCategories`, `useAvailableStock` (or stockLevels), filters
  All/Low/Out/Inactive, search, sort name/quantity/status, category grouping, status colors. Cashier:
  read-only (no add/edit/restock links).
- Product form (manager+, online-only for saves): zod validation; category select + inline create
  (`from('categories').insert(...)`, then update Dexie); price & cost via `parseAmountToCents`;
  cost writes `product_costs` upsert; barcode/SKU unique errors via `friendlyError`; threshold;
  track_stock toggle; is_active toggle ("Active" off = deactivate/soft delete); on save writes
  Supabase then upserts the row into Dexie (update Dexie stockLevels if new) and navigates to `/stock`.
  Editing existing product prefill; show note that price changes are audited. Offline → show
  "You're offline — this needs internet".
- Restock: pick product (search/scan), quantity > 0, optional note → `add_stock_movement` with
  `p_type: 'restock'`; bulk restock list with per-line submit results; update Dexie stockLevels /
  trigger `pullAll()` after success. Spoilage: `p_type: 'spoilage'`, reason required (≥ 3 chars).
- Stocktake: list tracked products with system qty (from Dexie/`useAvailableStock` or `stockLevels`),
  type counted numbers, preview differences, submit `stocktake_count` per changed line, summary
  report; save in-progress count in meta key `stocktake_draft` (survives reload).
- Opening stock wizard: paste CSV or upload `.csv` file (parse client-side), columns:
  `name,category,price,cost,opening_qty,threshold,barcode,unit,sku` (only name, price, opening_qty
  required; others optional), preview + per-row validation errors, downloadable template
  (`OPENING_STOCK_CSV_TEMPLATE` + blob download), submit creates categories (by name, reuse existing),
  products, `product_costs`, and `add_stock_movement(... 'opening', qty)` per product; show per-row
  results; then `pullAll()`. Pure parsing/validation in `csvImport.ts` with tests (`csvImport.test.ts`).
- Movements: `from('stock_movements').select(...).eq('product_id', id).order('created_at', {ascending:false}).limit(200)`,
  resolve `created_by` names from `profiles` if accessible (manager can select profiles) — table type,
  qty, reason, who, when; offline message.
- All manager actions online-only; after RPC success refresh Dexie (either update stockLevels from
  RPC `quantity` or call `pullAll()` and await). Errors via `friendlyError(err, role)` toast.

### T7 `src/features/customers/**` + `src/features/shifts/**`

```ts
// src/features/customers/index.ts
export { CustomersPage } from './CustomersPage';
// src/features/shifts/index.ts
export { ShiftsPage } from './ShiftsPage';
```

- Customers: list/search from Dexie `useCustomers()` (add customer via `enqueueAddCustomer` — works
  offline), balances from RPC `get_customer_balances` (online; cache last result in meta key
  `balances_cache` so page shows last values offline with a hint), show balance KES; Settle tab
  (amount cents > 0, method cash/mpesa/card, reference optional) → `enqueueRecordTabPayment` works
  offline; manager+: edit customer (name/phone/notes, deactivate is_active=false) online via
  `from('customers').update(...)` + update Dexie; tab history (manager+) from `payments` where
  customer_id = id (kind sale/tab_settlement, method, amount, status, created_at) online.
- Shifts: `useOpenShift()` local meta; open shift form (opening float via amount input/NumberPad) →
  `enqueueOpenShift` (offline OK, idempotent uuid); close shift: cashier enters **counted cash
  first** — screen must NOT show expected cash before submission; submit → `enqueueCloseShift`; the
  variance/expected/counted result is stored by the sync engine in meta
  `closeShiftResultKey(shiftId)` (`CloseShiftResultMeta` in cents) when synced — display it after
  close when available, with an "awaiting sync" state until then. Manager/owner: list all shifts
  (online query `from('shifts').select('*').order('opened_at', {ascending:false}).limit(100)`; resolve
  cashier names from `profiles`), show opening float, expected/counted/variance (red/green), notes,
  open/closed; cache last list in meta key `shifts_cache` for offline viewing.
  Offline queue note: `open_shift`/`close_shift` go through the outbox (FIFO).

---

## 8. Wave 3 feature contracts

### T8 `src/features/sales/**` → `export { SalesPage } from './SalesPage'` (in `index.ts`)

- Cashier: today's sales (Nairobi day) from `useLocalSales()` filtered to today + (when online)
  fetched own sales not in local DB (`from('sales').select(...).eq('cashier_id', profile.userId)...`
  then receipt via `get_receipt` or `localSales`), with sync badge Synced / Waiting / Failed.
  Tap → receipt viewer modal (use `Receipt` + `localSaleToReceipt` for local sales;
  `serverReceiptToReceipt` + `get_receipt` RPC for server-only sales; settings from `useSettings()`,
  paper width from `useDevicePreferences()`), reprint via Print button (`window.print()`), Share text
  via `receiptToText` + Web Share/clipboard.
- Manager/owner: date range (default today, quick chips Today/Yesterday/7 days + custom date inputs),
  cashier filter, payment method filter, status voided filter; online queries to `sales`
  (join not available in PostgREST without FKs? FKs exist: `sales` → profiles for cashier; select
  `*, cashier:cashier_id(full_name)`, payments via `payments(method,status)`, items via
  `sale_items(product_name...)` — or fetch payments separately and map by sale_id; simplest: fetch
  sales with embedded `payments(method,status)` and `cashier:cashier_id(full_name)`).
  Totals: revenue (completed), count, discounts, voided count/value; cached last query in meta for
  offline display. Tap sale → receipt viewer (from server data via `get_receipt`) with **Void** button
  (online only; hidden/disabled for cashier and for already-voided sales) → modal requiring reason
  (≥ 3 chars) + second explicit confirm (`ConfirmDialog requireTypedText` or explicit checkbox) →
  `rpc('void_sale', { p_sale_id, p_reason })` → toast, refresh list + `pullAll()`. Voided sales show
  clear VOID badge and reason. No edit/delete anywhere.
- Row rendering with big tap targets; empty states.

### T9 `src/features/dashboard/**` → `export { DashboardPage } from './DashboardPage'` (in `index.ts`)

- Manager/owner only (route-guarded too). Online-only data, but cache last loaded payload per filter
  key in meta `dashboardCacheKey(key)` and show it with an "Offline — showing last loaded data" banner
  when offline or fetch fails.
- Date selector: Today (default), Yesterday, 7d, 30d, Custom (from/to date inputs) using Nairobi day
  strings (`todayNairobi`, `addDaysNairobi`) and view `day` column (YYYY-MM-DD).
- Queries (views, RLS security_invoker): `v_daily_sales` (gte/lte day), `v_sales_by_method`,
  `v_product_performance` (for profit/revenue/units; `profit` exists in view), `sales` for
  voids-by-user & staff performance? Use:
  - Revenue, #Sales, Avg sale, Voids (count + value), Discounts from `v_daily_sales` sums.
  - Cash vs M-Pesa vs Card vs Tab split from `v_sales_by_method`.
  - Revenue by day chart, revenue by method chart, top 10 products by units & by revenue (recharts,
    lazy-loaded: `const Charts = lazy(() => import('./DashboardCharts'))` inside a Suspense with
    Skeleton), profit (revenue − cost) from `v_product_performance.profit`.
  - Low/out of stock panel: from `v_stock_overview` where stock_status in ('low','out') and is_active,
    one-tap Restock link (`/stock/restock?product=<id>`); refresh on `useRealtimeEvent(DATA_CHANGED_EVENT)`.
  - Cash-up variances: `from('shifts').select('id, opened_at, closed_at, expected_cash, counted_cash,
variance, notes, opened_by').not('closed_at','is',null).order('opened_at',{ascending:false}).limit(20)`
    - cashier names.
  - Staff performance: sales per cashier (count + revenue) for the range — can aggregate from
    `v_product_performance`? No cashier there; query `sales` (`cashier_id, total, status, sold_at,
cashier:cashier_id(full_name)`) filtered by range; voids by user (`status='voided'` group by
    `voided_by`) — fetch `sales` with `status, total, voided_by, voided:voided_by(full_name)`.
  - Refresh button (`pull-to-refresh` optional; button required). CSV export of selected range: sales
    summary (daily), sales-by-method, product performance — build CSV client-side from already fetched
    data, download blob (`exportCsv(filename, rows)` helper in feature). Lazy-load CSV helpers if heavy
    (not necessary; put export helpers in `src/features/dashboard/csvExport.ts` with unit test).
- Phone-first layout (cards stack, charts responsive width/height, big numerals).

### T10 `src/features/alerts/**` + `src/sw.ts`

```ts
// src/features/alerts/index.ts
export { AlertsPage } from './AlertsPage';
export { useUnacknowledgedAlertCount } from './useUnacknowledgedAlertCount'; // number; 0 for cashier/offline
```

- AlertsPage (manager/owner): list alerts from `alerts` table order created_at desc limit 100, with
  product names from Dexie `useProducts()` (or join `products(name, unit)`), filter Unacknowledged
  default / All; each row: product, "Low: 4 left (reorder at 12)" / "Out of stock", time, Acknowledge
  button (`rpc('acknowledge_alert', { p_alert_id })`, online only), shortcut link to
  `/stock/restock?product=<id>`; refresh on `useRealtimeEvent(ALERT_EVENT)` + DATA_CHANGED_EVENT;
  cached last alerts in meta for offline view (ack disabled offline).
- Badge hook `useUnacknowledgedAlertCount`: for manager/owner only; count alerts where
  `acknowledged_at is null`; updates on ALERT_EVENT; returns 0 when offline/cashier. Must be safe to
  call from the app shell on every page.
- Push notifications (`src/features/alerts/push.ts`): "Enable notifications on this device" button:
  - Show current Notification.permission state; handle denied state message; handle iOS Safari not
    installed (standalone check `window.matchMedia('(display-mode: standalone)').matches` or
    navigator.standalone) with an instructions card ("Add to Home Screen first"); handle missing VAPID
    key (`env.hasVapidKey` false → explain setup needed, disable button);
  - Register with `navigator.serviceWorker.ready`, `registration.pushManager.subscribe({ userVisibleOnly:
true, applicationServerKey: urlBase64ToUint8Array(env.vapidPublicKey) })`, then upsert into
    `push_subscriptions` with `{ user_id, endpoint, p256dh: key, auth_key: auth, user_agent }` — columns
    from PROMPT §5.3 (`endpoint, p256dh, auth_key, user_agent` + user_id).
  - Toggle "Notify me about low stock" updates `profiles.notify_low_stock` (own row) online.
- `src/sw.ts` (T10 owns; injectManifest): workbox precache + cleanup, `push` event → show notification
  `{ title, body, tag, data: { url } }`, `notificationclick` → focus existing client or
  `clients.openWindow(url)`, `message` SKIP_WAITING → `self.skipWaiting()`. Keep `self.__WB_MANIFEST`
  precache injection working with `npm run build` (must build!). TypeScript for sw uses WebWorker lib
  (tsconfig.sw.json includes only src/sw.ts — do not import browser-only code).

### T11 `src/features/staff/**` + `src/features/settings/**`

```ts
// src/features/staff/index.ts
export { StaffPage } from './StaffPage';
// src/features/settings/index.ts
export { SettingsPage } from './SettingsPage';
export { SyncIssuesPage } from './SyncIssuesPage';
export { AuditLogPage } from './AuditLogPage';
```

- StaffPage (owner): list profiles (`from('profiles').select('*').order('full_name')`), name, email,
  phone, role, active; create staff form (full_name, email, phone, role select, temporary password
  ≥ 8) → `supabase.functions.invoke('create-staff', { body })` with friendly errors (already exists
  etc.); change role / activate-deactivate via `from('profiles').update({ role | is_active }).eq('id', id)`
  (show DB error nicely, e.g. last active owner); reset password link:
  `supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/reset-password' })`.
  Online-only actions with clear offline message. Cache list in meta for offline viewing.
- SettingsPage: sections adaptive by role:
  - Owner (online writes): club name, receipt footer, default low-stock threshold, require open shift
    toggle, auto-lock minutes → upsert `settings` rows via `supabase.from('settings').upsert(...)` +
    `writeSettingLocal(key, value)` so Dexie updates immediately; permission error for non-owner.
  - Device (all roles, offline OK): device id rename (`sanitizeDeviceId`/`isValidDeviceId`, writes meta
    `META.deviceId`), receipt paper width 58/80 (`setDevicePreference('receiptPaperWidth', ...)`),
    sound on/off, theme dark/light; "Sync now" button (`syncNow()` with toast + status),
    "Export unsynced sales" (`exportUnsyncedSales()`), link to `/sync`, PWA install info.
  - About: app version (`env.appVersion`), build time (`env.buildTime`), environment check showing
    if Supabase env vars / VAPID key are missing (`env.isSupabaseConfigured`, `env.hasVapidKey`).
- SyncIssuesPage (all roles): outbox items from `useOutboxItems()` + `useSyncStatus()`,
  `useClockDriftWarning()`; cashier sees only items where `actorId === profile.userId` or actorId
  null; manager/owner see all. Each item: type label, local ref / created time, status badge
  (Waiting / Sending / Failed), attempts, lastError; buttons Retry (`retryOutboxItem`) for all,
  Dismiss (`dismissOutboxItem` + confirm) manager/owner only; "Sync now"; "Export unsynced sales as
  JSON" (`exportUnsyncedSales()`); empty state when queue clean. Explain clock drift warning if set.
- AuditLogPage (owner): `from('audit_log').select('*').order('created_at', {ascending:false})`
  paginated (limit 100, "Load more"), filters by action (select from known actions or free text) and
  date range (Nairobi day range), table/rows with time, action, entity, actor name (profiles lookup),
  details JSON summary (e.g. price old → new, void reason). Online-only with clear message.

---

## 9. App shell contract (T12 — orchestrator)

Files: `src/App.tsx`, `src/routes.tsx`, `src/main.tsx` (if needed), `src/app/**`
(`AppShell.tsx`, `TopBar.tsx`, `BottomNav.tsx`, `SideNav.tsx`, `MorePage.tsx`, `ErrorBoundary.tsx`,
`PwaPrompts.tsx`, `StorageWarning.tsx`, `nav.ts`).

- Providers order: `ErrorBoundary` > `ToastProvider` > `AuthProvider` > `BrowserRouter` > `AppRoutes`.
- `AppShell` wraps protected routes: top bar (club name from `useSettings().clubName`, sync indicator
  from `useSyncStatus()` — online/offline, unsynced sales count, "last synced …" via `timeAgo`,
  red dot when failedCount > 0; tapping opens `/sync`; user menu with name/role + Logout guarded by
  unsynced-sales check: if `unsyncedSalesCount > 0` show ConfirmDialog requiring explicit confirm /
  export first), bottom tab bar on <lg (Sell, Sales, Stock, More; manager/owner see Dashboard/Alerts
  in `More` or more tabs; badges for alerts count via `useUnacknowledgedAlertCount`), side nav on
  ≥1024px. MorePage lists all role-allowed links (Customers, Shifts, Dashboard, Alerts, Staff,
  Settings, Sync, Audit log) + logout.
- `LockScreen` overlay when `useAuth().locked`; logout; PWA: register SW with `virtual:pwa-register`
  `registerSW({ immediate: true, onNeedRefresh, onOfflineReady })` — show "New version available —
  Reload" banner; clicking Reload calls `updateSW(true)` only after confirming if
  `hasUnfinishedCart()` (import from `@/features/sell`); `navigator.storage.persist()` at startup and
  warning card if false; install hint for PWA (beforeinstallprompt on Android/Chrome; iOS Safari
  "Share → Add to Home Screen" hint), dismissible, stored in meta/localStorage.
- Apply theme from `useDevicePreferences()` at boot.
- Global error boundary with friendly fallback + Reload button.
- Routes as per table; lazy-load non-sell pages with `React.lazy` + Suspense fallback skeletons; sell
  route is the index route. `/dev/ui` only when `import.meta.env.DEV`.
