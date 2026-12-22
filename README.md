# Front Page Club POS

An offline-first point-of-sale progressive web app (PWA) for **Front Page Club**, a small club in Kenya.
Cashiers can keep selling when the internet drops; sales queue locally and sync automatically when the
connection returns. Managers and owners get sales history, stock management, low-stock alerts, cash-up
variances, a reporting dashboard and staff management — all backed by Supabase with role-based access
(owner / manager / cashier). Currency is KES, timezone is Africa/Nairobi.

## Features

- **Installable PWA** — works on tablets, phones and desktops; offline shell and data via Dexie/IndexedDB.
- **Reliable offline sync** — sales, shifts, customers and tab payments go through an outbox with retries;
  catalogue and stock pull incrementally with a safe overlap so late rows are never missed.
- **Sell screen** — touch-friendly product grid, cart, held carts, favourites, discounts (manager/owner),
  cash / M-Pesa / card / tab payments, printable and shareable receipts.
- **Stock** — restock, spoilage, stocktake, opening-stock CSV import, low/out-of-stock status.
- **Sales history** — date range, cashier/payment/void filters, receipt viewer, voids (manager/owner,
  online), "Price mismatch" flags from server-side totals, manager-only visibility for sensitive data.
- **Dashboard** — revenue, payment split, profit, voids, staff performance, cash-up variances,
  sales with price mismatches, CSV export, and a last-loaded cache for offline viewing.
- **Customers & tabs** — balances, tab settlement, payment history.
- **Shifts & cash-up** — opening float, expected vs counted cash, variance.
- **Alerts** — low-stock alerts with optional Web Push, email (Resend) and SMS (Africa's Talking),
  plus a retrying sweep.
- **Staff & audit** — owner-only staff management via an Edge Function and an owner-only audit log.

## Tech stack

| Layer | Technology |
| --- | --- |
| UI | React 18, TypeScript, React Router, Tailwind CSS, lucide-react, Recharts |
| Build / PWA | Vite 5, `vite-plugin-pwa` (injectManifest + Workbox), Vitest + Testing Library |
| Local data | Dexie (IndexedDB) with `dexie-react-hooks` live queries |
| Backend | Supabase: Postgres + RLS, Auth, Realtime, Edge Functions (Deno), Storage |
| Validation | Zod at the sync boundary |
| Tooling | ESLint, Prettier, TypeScript strict typecheck |

## Documentation

- [Setup Guide](docs/SETUP.md) — create the Supabase project, run the schema, create the owner, configure `.env`, deploy functions and webhooks.
- [Deploy Guide](docs/DEPLOY.md) — build and host the static PWA (Cloudflare Pages, Netlify, etc.).
- [User Guide](docs/USER_GUIDE.md) — how cashiers, managers and owners use the till.
- [Assumptions](docs/ASSUMPTIONS.md) — decisions taken where the specification was open.
- [Contracts](docs/CONTRACTS.md) — architecture and data contracts.
- [Final Report](docs/FINAL_REPORT.md) — what was built and verified.

## Quick start

Prerequisites: Node.js 20+, npm, and a Supabase project (see [Setup Guide](docs/SETUP.md)).

```bash
git clone https://github.com/Error-code22/Front-Page-Club.git
cd Front-Page-Club
npm install
```

Create `.env` from `.env.example` and fill in your Supabase project URL and anon/publishable key:

```bash
cp .env.example .env      # Windows PowerShell: Copy-Item .env.example .env
```

Then start the dev server:

```bash
npm run dev
```

> **Security:** only the Supabase anon/publishable key belongs in `.env` / this client. Never put the
> `service_role` key in `.env`, the app bundle or git. Row Level Security enforces roles server-side.
> The `service_role` key is used only by Edge Function secrets.

## Dev commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Typecheck and build the production PWA into `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run typecheck` | Typecheck app, node and service-worker TypeScript configs |
| `npm run lint` | Run ESLint |
| `npm run test -- --run` | Run the Vitest suite once (`npm test` watches) |
| `npm run format` | Format the repo with Prettier |

Before committing, run: `npm run typecheck && npm run lint && npm run test -- --run && npm run build`.

## Project structure

```
src/
  features/      Screen-level modules (sell, sales, dashboard, stock, customers, shifts, staff, alerts, ...)
  components/    Shared UI kit (Button, Badge, Modal, Sheet, Toast, ...)
  db/            Dexie database, meta helpers, live-query hooks
  sync/          Pull, outbox engine, payload schemas, realtime events, status
  auth/          Session, role guards, lock screen
  lib/           Money, time, env, storage, clipboard, errors
  types/         Database row types and domain types
  sw.ts          Service worker (precache, push, notification click)
supabase/
  schema.sql     Full database: tables, indexes, RLS, RPCs, views, triggers
  migrations/    002 sync safety, 003 alert sweep cron, 004 receipt payment_difference,
                 005 alerts webhook trigger
  functions/     Edge Functions (notify-owners, create-staff) and shared helpers
  seed_demo.sql  Optional demo data for a test project
docs/            Setup, deploy, user guide, contracts, assumptions, QA
```

## License

Private project for Front Page Club. All rights reserved.
