# Deploy Guide — Front Page Club POS

**Audience:** Developer deploying to production hosting

---

## 1. Build

```powershell
npm run build
```

This produces `dist/` with the SPA and `dist/sw.js` service worker. The build includes:

- TypeScript typecheck (all 3 tsconfigs)
- Vite production build with minification
- PWA service worker generation via `vite-plugin-pwa` (injectManifest)

---

## 2. Hosting Options

The app is a static SPA. Any static host works:

### Cloudflare Pages (Recommended)

```powershell
# Connect your Git repo in Cloudflare Pages dashboard
# Build command: npm run build
# Build output directory: dist
# Compatibility flag: auto
```

Add `_redirects` for SPA fallback (already in `public/`):

```
# public/_redirects
/*    /index.html   200
```

### Netlify

Connect your Git repo. Build command: `npm run build`, publish directory: `dist`.
Add a `public/_redirects` file with the SPA fallback rule above.

### Vercel

Connect your Git repo. Vercel auto-detects Vite. Add a `vercel.json`:

```json
{
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]
}
```

---

## 3. Environment Variables (Production)

Set these in your hosting provider's environment variables dashboard:

| Variable                 | Value                                |
| ------------------------ | ------------------------------------ |
| `VITE_SUPABASE_URL`      | Your Supabase project URL            |
| `VITE_SUPABASE_ANON_KEY` | Your Supabase anon key               |
| `VITE_APP_NAME`          | Front Page Club                      |
| `VITE_VAPID_PUBLIC_KEY`  | (Optional) VAPID public key for push |

> **Never** set `VITE_SUPABASE_ANON_KEY` to the `service_role` key. The client must only use the anon key.

---

## 4. Edge Functions (Optional — for push notifications)

The `notify-owners` edge function sends push/email/SMS when low-stock alerts are created. To deploy:

```powershell
supabase functions deploy notify-owners
```

Set these secrets in your Supabase project:

| Secret              | Description                             |
| ------------------- | --------------------------------------- |
| `VAPID_PUBLIC_KEY`  | From `npx web-push generate-vapid-keys` |
| `VAPID_PRIVATE_KEY` | From `npx web-push generate-vapid-keys` |
| `VAPID_SUBJECT`     | `mailto:your-email@example.com`         |
| `RESEND_API_KEY`    | (Optional) Email notifications          |
| `RESEND_FROM_EMAIL` | (Optional) Sender email                 |
| `AT_USERNAME`       | (Optional) Africa's Talking SMS         |
| `AT_API_KEY`        | (Optional) Africa's Talking SMS         |
| `AT_SENDER_ID`      | (Optional) SMS sender ID                |
| `WEBHOOK_SECRET`    | Secret for webhook mode                 |

The `create-staff` edge function is used by the Staff screen:

```powershell
supabase functions deploy create-staff
```

---

## 5. PWA / Install

The app is a PWA. On first load, the browser may show an install prompt. Users can also:

- **Android/Chrome:** Menu → "Add to Home Screen"
- **iOS Safari:** Share → "Add to Home Screen"

The service worker precaches ~27 entries (~1.3 MB) and works offline automatically.

---

## 6. Database Migrations

Schema changes go in `supabase/schema.sql`. Apply via Supabase dashboard SQL Editor. Do not use `supabase db push` unless you have Docker running locally (the CLI needs Docker for local DB operations).
