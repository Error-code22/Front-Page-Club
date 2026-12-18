import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, KeyRound, Loader2, Mail } from 'lucide-react';
import { env } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import { friendlyError, validatePassword, withTimeout } from '@/lib/errors';

const AUTH_TIMEOUT_MS = 15_000;

const INPUT_CLASS =
  'min-h-tap w-full rounded-xl border border-border bg-surface-2 px-4 text-base text-fg ' +
  'placeholder:text-muted focus:border-brand focus:outline-none disabled:opacity-60';

const SUBMIT_CLASS =
  'inline-flex min-h-tap w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 ' +
  'text-base font-semibold text-brand-fg disabled:cursor-not-allowed disabled:opacity-60';

function hasRecoveryParams(): boolean {
  if (typeof window === 'undefined') return false;
  const hash = window.location.hash;
  const search = window.location.search;
  return (
    hash.includes('type=recovery') ||
    hash.includes('access_token=') ||
    search.includes('code=')
  );
}

/** Shown when the user arrived through a Supabase recovery link. */
function SetNewPasswordForm(): ReactElement {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy || done) return;
    const passwordError = validatePassword(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const { error: updateError } = await withTimeout(
        supabase.auth.updateUser({ password }),
        AUTH_TIMEOUT_MS,
      );
      if (updateError) {
        setError(friendlyError(updateError, null));
        setBusy(false);
        return;
      }
      setDone(true);
      setBusy(false);
      timerRef.current = window.setTimeout(() => navigate('/', { replace: true }), 800);
    } catch (thrown) {
      setError(friendlyError(thrown, null));
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div role="status" className="text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-success" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-bold text-fg">Password updated</h2>
        <p className="mt-1 text-sm text-muted">Taking you to the app…</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-bold text-fg">
          <KeyRound className="h-5 w-5 text-brand" aria-hidden="true" />
          Set a new password
        </h2>
        <p className="mt-1 text-sm text-muted">Use at least 8 characters.</p>
      </div>

      <div>
        <label htmlFor="new-password" className="mb-1.5 block text-sm font-medium text-fg">
          New password
        </label>
        <input
          id="new-password"
          name="new-password"
          type="password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={busy}
          className={INPUT_CLASS}
        />
      </div>

      <div>
        <label htmlFor="confirm-password" className="mb-1.5 block text-sm font-medium text-fg">
          Confirm new password
        </label>
        <input
          id="confirm-password"
          name="confirm-password"
          type="password"
          autoComplete="new-password"
          placeholder="Repeat the password"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          disabled={busy}
          className={INPUT_CLASS}
        />
      </div>

      {error && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}

      <button type="submit" disabled={busy} className={SUBMIT_CLASS}>
        {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
        {busy ? 'Saving…' : 'Update password'}
      </button>
    </form>
  );
}

/** Default view: ask for the email and send a Supabase reset link. */
function RequestResetForm(): ReactElement {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const trimmed = email.trim();
    if (!trimmed) {
      setError('Enter your email address.');
      return;
    }
    setError(null);
    setSent(false);
    setBusy(true);
    try {
      const { error: resetError } = await withTimeout(
        supabase.auth.resetPasswordForEmail(trimmed, {
          redirectTo: `${window.location.origin}/reset-password`,
        }),
        AUTH_TIMEOUT_MS,
      );
      if (resetError) {
        setError(friendlyError(resetError, null));
        setBusy(false);
        return;
      }
      setSent(true);
      setBusy(false);
    } catch (thrown) {
      setError(friendlyError(thrown, null));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-bold text-fg">
          <Mail className="h-5 w-5 text-brand" aria-hidden="true" />
          Reset your password
        </h2>
        <p className="mt-1 text-sm text-muted">
          Enter your email and we&apos;ll send you a link to set a new password.
        </p>
      </div>

      <div>
        <label htmlFor="reset-email" className="mb-1.5 block text-sm font-medium text-fg">
          Email
        </label>
        <input
          id="reset-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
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

      {error && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}

      {sent && (
        <p
          role="status"
          className="rounded-xl border border-success/40 bg-success/10 p-3 text-sm text-fg"
        >
          If that email has an account, a reset link is on its way. Check your inbox.
        </p>
      )}

      <button type="submit" disabled={busy} className={SUBMIT_CLASS}>
        {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
        {busy ? 'Sending…' : 'Send reset link'}
      </button>
    </form>
  );
}

/**
 * Handles the Supabase recovery link (session arrives via detectSessionInUrl)
 * to set a new password; otherwise offers to request a reset email.
 */
export function ResetPasswordPage(): ReactElement {
  const [recovery, setRecovery] = useState<boolean>(() => hasRecoveryParams());

  useEffect(() => {
    const { data: subscription } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
    });
    return () => {
      subscription.subscription.unsubscribe();
    };
  }, []);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 py-8">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <h1 className="text-3xl font-extrabold tracking-tight text-brand">{env.appName}</h1>
          <p className="mt-1 text-sm text-muted">
            {recovery ? 'Choose a new password' : 'Password help'}
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-5 shadow-lg">
          {recovery ? <SetNewPasswordForm /> : <RequestResetForm />}
        </div>

        <div className="mt-4 flex justify-center">
          <Link
            to="/login"
            className="inline-flex min-h-tap items-center gap-2 px-2 text-sm font-medium text-brand underline underline-offset-4"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to login
          </Link>
        </div>
      </div>
    </main>
  );
}
