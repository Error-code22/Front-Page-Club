import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, Eye, EyeOff, Info, Loader2, X } from 'lucide-react';
import { env } from '@/lib/env';
import { useAuth } from './useAuth';

type LoginLocationState = { from?: string } | null;

const INPUT_CLASS =
  'min-h-tap w-full rounded-xl border border-border bg-surface-2 px-4 text-base text-fg ' +
  'placeholder:text-muted focus:border-brand focus:outline-none disabled:opacity-60';

/** Email + password staff login. No sign-up UI anywhere (owner creates staff). */
export function LoginPage(): ReactElement {
  const { status, signIn, notice, clearNotice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as LoginLocationState;
  const from = state?.from && state.from !== '/login' ? state.from : '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const updateOnline = (): void => setOffline(!navigator.onLine);
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    updateOnline();
    return () => {
      mountedRef.current = false;
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, []);

  if (status === 'signed_in') {
    return <Navigate to={from} replace />;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Enter your email and password.');
      return;
    }
    setError(null);
    setBusy(true);
    const result = await signIn(trimmedEmail, password);
    if (!mountedRef.current) return;
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    navigate(from, { replace: true });
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 py-8">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <h1 className="flex justify-center">
            <img
              src="/brand/logo.png"
              alt={env.appName}
              width={512}
              height={465}
              draggable={false}
              className="h-24 w-auto sm:h-28"
            />
          </h1>
          <p className="mt-1 text-sm text-muted">Staff login</p>
        </div>

        {!env.isSupabaseConfigured && (
          <div
            role="status"
            className="mb-4 flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm text-fg"
          >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
            <p>
              Supabase is not configured yet. Copy <code>.env.example</code> to <code>.env</code>,
              add your project URL and anon key, then restart the dev server.
            </p>
          </div>
        )}

        {notice && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm text-fg"
          >
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden="true" />
            <p className="flex-1 pt-2">{notice}</p>
            <button
              type="button"
              onClick={clearNotice}
              aria-label="Dismiss notice"
              className="inline-flex min-h-tap min-w-tap shrink-0 items-center justify-center rounded-lg text-muted hover:text-fg"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-lg"
        >
          <div>
            <label htmlFor="login-email" className="mb-1.5 block text-sm font-medium text-fg">
              Email
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={busy}
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor="login-password" className="mb-1.5 block text-sm font-medium text-fg">
              Password
            </label>
            <div className="relative">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Your password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={busy}
                className={`${INPUT_CLASS} pr-14`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 inline-flex min-h-tap min-w-tap items-center justify-center rounded-xl px-3 text-muted hover:text-fg"
              >
                {showPassword ? (
                  <EyeOff className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Eye className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <p role="alert" className="text-sm font-medium text-danger">
              {error}
            </p>
          )}

          {offline && (
            <p
              role="status"
              className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-fg"
            >
              You&apos;re offline. Log in when you have internet — after that the app works offline.
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-tap w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-base font-semibold text-brand-fg disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
            {busy ? 'Logging in…' : 'Log in'}
          </button>

          <div className="flex justify-end">
            <Link
              to="/reset-password"
              className="inline-flex min-h-tap items-center px-1 text-sm font-medium text-brand underline underline-offset-4"
            >
              Forgot password?
            </Link>
          </div>
        </form>

        <p className="mt-5 text-center text-xs leading-relaxed text-muted">
          Owner account not created yet? Create it in Supabase → Authentication → Users. Staff
          accounts are created by the owner inside the app.
        </p>
      </div>
    </main>
  );
}
