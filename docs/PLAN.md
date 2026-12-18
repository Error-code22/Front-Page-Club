# PLAN — Front Page Club POS

Orchestrator: main agent. Subagents: `general` for implementation tasks, `explore` for read-only QA.
Each task = one subagent dispatch + orchestrator verification (`typecheck`, `lint`, `test -- --run`,
`build`) + code review + commit + fix dispatch if needed. One task should be ~150–400 lines of code.

## Phase 0 — Plan & contracts (orchestrator) ✅
- Read `PROMPT.md` and `supabase/schema.sql` fully.
- Scaffold Vite + React 18 + TS strict + Tailwind + ESLint + Prettier + Vitest + PWA (`injectManifest`),
  alias `@/`.
- Foundation: `src/types/db.ts`, `src/types/domain.ts`, `src/lib/{env,supabase,money,ids,errors,time,preferences}.ts`,
  `src/db/{dexie,meta,settings,stock,hooks}.ts`, icons, `_redirects`, tests for money.
- `docs/PLAN.md`, `docs/CONTRACTS.md`, `docs/ASSUMPTIONS.md`.
- Verify shell green; commit.

## Tasks

| # | Task | Owns (create/edit only these) | May read | Depends on | Key acceptance criteria |
|---|---|---|---|---|---|
| T1 | `ui-kit` | `src/components/**` (except `src/components/layout/**`), `src/dev/UiPage.tsx`, `tailwind.config.ts` (token additions only) | everything | Phase 0 | All components in CONTRACTS §3 exported from `src/components/index.ts`; 48px tap targets; dark tokens; `UiPage` renders all; typecheck/lint clean |
| T2 | `sync-engine` | `src/sync/**` | foundation, types, components | Phase 0 | Outbox enqueue APIs, engine (FIFO, classification, backoff, idempotent retry), pull with cursors, realtime, status hooks; unit tests (classification, backoff, ordering, retry/idempotency, corrupt payload, enqueue); no network await in enqueue |
| T3 | `auth` | `src/auth/**` | foundation, sync, components | Phase 0 (can run with T2 via documented `@/sync` barrel) | AuthProvider offline session cache, login/reset screens, RequireRole, LockScreen, deactivation handling, signOut stops sync; role-guard tests |
| T4 | `edge-functions` | `supabase/functions/**` | schema, docs | Phase 0 | `_shared/{cors,supabase,auth}.ts`, `notify-owners/index.ts` (webhook secret + sweep, push/email/SMS, idempotent processed_at, 404/410 cleanup), `create-staff/index.ts` (owner check, admin.createUser, profile update), `mpesa/README.md` stub only, functions README |
| T5 | `sell` | `src/features/sell/**` | foundation, types, components, sync, auth | T1, T2 | POS screen per PROMPT §6.2: grid, chips, search+scanner, cart, held carts (5), payment sheet (cash/mpesa/card/tab, split, manager discount+note), offline confirm via `enqueueCreateSale`, success screen Print/Share/New sale, Receipt + `receiptToText` + `receiptData` helpers; cart + receipt tests; no recharts import; `hasUnfinishedCart()` exported |
| T6 | `inventory` | `src/features/inventory/**` | foundation, types, components, sync | T1, T2 | List (role-aware, read-only cashier), product form (zod, category inline create, cost in `product_costs`, unique errors, soft delete), restock (single+bulk), spoilage (reason), stocktake (preview, local draft, summary), opening-stock CSV wizard (template, parse+validate tests), movement history; online-only writes with offline message; RPCs only per schema |
| T7 | `customers-shifts` | `src/features/customers/**`, `src/features/shifts/**` | foundation, types, components, sync | T1, T2 | Customers list/search/add (offline via enqueue), balances, settle tab (offline via enqueue), manager edit/deactivate + tab history; shifts: open (idempotent), close counted-cash-first with post-submit variance, manager all-shifts list/variances/notes; offline queues via outbox |
| T8 | `sales-history` | `src/features/sales/**` | foundation, types, components, sync, sell receipt helpers | T5 | Cashier today's device/own sales + sync badges + receipt viewer/reprint; manager range/cashier/method/status filters + totals + receipt + void flow (reason ≥3, explicit confirm, online-only, `void_sale`) ; no edit/delete; VOID badge + reason; tests for any pure filter helpers |
| T9 | `dashboard` | `src/features/dashboard/**` | foundation, types, components, sync | T1, T2 | Phone-first dashboard: date selector (Nairobi day), cards, method split, lazy recharts (revenue by day/method, top 10 products units & revenue, profit), low/out panel with restock shortcut + realtime refresh, variances list, staff performance, voids by user, refresh, cache fallback offline, CSV export (tested helper) |
| T10 | `alerts-push` | `src/features/alerts/**`, `src/sw.ts` | foundation, types, components, sync, schema | T1, T2 | Alerts list (product, low/out message, time, acknowledge, restock shortcut, realtime refresh, cache), unacknowledged badge hook, push enable flow (permission states, iOS install hint, VAPID, `push_subscriptions` upsert, `notify_low_stock` toggle), `sw.ts` push/notificationclick/precache; build succeeds |
| T11 | `staff-settings` | `src/features/staff/**`, `src/features/settings/**` | foundation, types, components, sync, schema | T1, T2, T3 (functions from T4 contract) | Staff list/create via `create-staff`/role/deactivate/reset link; Settings owner/device/about sections; SyncIssues (outbox list, retry/dismiss, export JSON, clock drift, sync now, role-filtered); Audit log viewer (filters, pagination); owner-only gating |
| T12 | `app-shell` (orchestrator) | `src/App.tsx`, `src/routes.tsx`, `src/main.tsx`, `src/app/**` | everything | T1–T11 | Providers, role-gated routes, shell (top bar with sync status + user menu/logout guard, bottom tabs, side nav), More page, LockScreen, error boundary, lazy loading, PWA update prompt (no forced reload with active cart), install hint, storage warning, theme apply |
| T13 | `qa-reviewer` (explore subagent) | `docs/QA_REPORT.md` only (read-only source) | everything | T12 | Checklist audit against PROMPT §2 invariants, §8, §11 edge cases, role gating, no fake features, no `any`, no service key, TODO/stub scan; lists violations by severity with file:line |
| T14 | `docs` | `docs/SETUP.md`, `docs/DEPLOY.md`, `docs/USER_GUIDE.md`, `docs/QA_CHECKLIST.md` | everything | T12 | Student-friendly setup (Supabase project, schema SQL, seed, owner user, disable signups, env, deploy functions, webhook, VAPID generation, hosting), deploy guide (Cloudflare Pages/Netlify/Vercel SPA fallback `_redirects`), one-pagers cashier/manager/owner, manual QA script incl. airplane-mode scenarios |
| F | Final report + fixes (orchestrator) | `docs/FINAL_REPORT.md`, fixes as needed | everything | All | All violations fixed; full verify green; clean working tree; final commit |

## Wave order
- Wave 1 (parallel): T1, T2, T3, T4.
- Wave 2 (parallel): T5, T6, T7.
- Wave 3 (parallel): T8, T9, T10, T11.
- Wave 4: T12 (orchestrator) → T13 QA → fixes → T14 docs → `docs/FINAL_REPORT.md` → verify & commit.

## Cross-cutting checks after each wave
- `npm run typecheck && npm run lint && npm run test -- --run && npm run build`
- Read the diff of each task; reject stubs/fakes, `any`, missing role gating, network calls inside
  Dexie-only UI paths, sales edit/delete UI, cost leakage to cashiers, offline blocking of sales.
