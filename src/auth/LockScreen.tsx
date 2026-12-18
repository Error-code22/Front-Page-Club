import { useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { useAuth } from './useAuth';

/**
 * Full-screen inactivity lock overlay. Unlocking re-verifies the signed-in
 * user's password with Supabase (online only); sign-out is handled by the app
 * shell, not here.
 */
export function LockScreen(): ReactElement {
  const { profile, unlock } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    if (!password) {
      setError('Enter your password.');
      return;
    }
    setError(null);
    setBusy(true);
    const result = await unlock(password);
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? 'Could not unlock. Please try again.');
      return;
    }
    setPassword('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lock-screen-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-bg p-6"
    >
      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 text-center shadow-xl">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand/15 text-brand">
          <Lock className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 id="lock-screen-title" className="mt-4 text-xl font-bold text-fg">
          Screen locked
        </h1>
        <p className="mt-1 text-sm text-muted">Enter your password to continue</p>
        <p className="mt-2 text-xs text-muted">
          Signed in as{' '}
          <span className="font-medium text-fg">{profile?.fullName || 'Staff'}</span>
          {profile ? ` (${profile.role})` : ''}
        </p>

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-3 text-left">
          <div>
            <label htmlFor="lock-password" className="mb-1.5 block text-sm font-medium text-fg">
              Password
            </label>
            <input
              id="lock-password"
              name="password"
              type="password"
              autoComplete="current-password"
              autoFocus
              placeholder="Your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={busy}
              className="min-h-tap w-full rounded-xl border border-border bg-surface-2 px-4 text-base text-fg placeholder:text-muted focus:border-brand focus:outline-none disabled:opacity-60"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm font-medium text-danger">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-tap w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-base font-semibold text-brand-fg disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
            {busy ? 'Unlocking…' : 'Unlock'}
          </button>
        </form>
      </div>
    </div>
  );
}
