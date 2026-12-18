import { env } from '@/lib/env';

/** Placeholder shell — replaced by the app shell (task T12). */
export default function App() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="text-center">
        <h1 className="text-2xl font-bold text-brand">{env.appName}</h1>
        <p className="mt-2 text-sm text-muted">App shell coming up…</p>
      </div>
    </main>
  );
}
