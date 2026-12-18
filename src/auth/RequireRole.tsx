import type { ReactElement, ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { APP_NAME } from '@/lib/env';
import type { UserRole } from '@/types/db';
import { useAuth } from './useAuth';

export interface RequireRoleProps {
  roles: UserRole[];
  children: ReactNode;
}

/**
 * Client-side role guard (UX only — RLS is the real security boundary).
 * - loading → splash screen
 * - signed out → redirect to /login (remembering where the user was going)
 * - wrong role → friendly "no access" card with a link back to Sell
 */
export function RequireRole({ roles, children }: RequireRoleProps): ReactElement {
  const { status, role } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen flex-col items-center justify-center gap-4 bg-bg p-6"
      >
        <p className="text-xl font-bold tracking-tight text-brand">{APP_NAME}</p>
        <div className="h-2 w-40 animate-pulse rounded-full bg-surface-2" aria-hidden="true" />
        <span className="sr-only">Loading…</span>
      </div>
    );
  }

  if (status === 'signed_out' || !role) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (!roles.includes(role)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg p-6">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 text-center shadow-lg">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-danger/15">
            <ShieldAlert className="h-8 w-8 text-danger" aria-hidden="true" />
          </div>
          <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-danger">
            Access denied
          </p>
          <h1 className="mt-1 text-xl font-bold text-fg">
            You don&apos;t have access to this page.
          </h1>
          <p className="mt-2 text-sm text-muted">
            Your role ({role}) can&apos;t open this screen.
          </p>
          <Link
            to="/"
            className="mt-6 inline-flex min-h-tap w-full items-center justify-center rounded-xl bg-brand px-4 text-base font-semibold text-brand-fg"
          >
            Go to Sell
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
