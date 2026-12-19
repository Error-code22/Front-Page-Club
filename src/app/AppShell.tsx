import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import { LockScreen, useAuth } from '@/auth';
import { SkeletonRows } from '@/components';
import { BottomNav } from './BottomNav';
import { SideNav } from './SideNav';
import { TopBar } from './TopBar';
import { PwaPrompts } from './PwaPrompts';
import { StorageWarning } from './StorageWarning';
import type { MoreOutletContext } from './MorePage';

function PageFallback(): JSX.Element {
  return (
    <div className="p-4 sm:p-6" role="status" aria-live="polite">
      <span className="sr-only">Loading page…</span>
      <div className="mb-6 h-7 w-40 animate-pulse rounded-lg bg-surface-2" />
      <SkeletonRows count={6} />
    </div>
  );
}

export interface AppShellProps {
  alertCount?: number;
}

/**
 * Authenticated app frame: top bar (club name, sync indicator, user menu),
 * bottom tabs on mobile, side nav on desktop, PWA prompts, storage warning and
 * the inactivity lock overlay.
 */
export function AppShell({ alertCount = 0 }: AppShellProps): JSX.Element {
  const { role, locked } = useAuth();
  const outletContext: MoreOutletContext = { alertCount };

  return (
    <div className="min-h-screen bg-bg text-fg">
      <SideNav role={role} alertCount={alertCount} />
      <div className="flex min-h-screen flex-col lg:pl-60">
        <TopBar />
        <main className="mx-auto min-w-0 w-full max-w-6xl flex-1 pb-24 lg:pb-8">
          <Suspense fallback={<PageFallback />}>
            <Outlet context={outletContext} />
          </Suspense>
        </main>
      </div>
      <BottomNav role={role} alertCount={alertCount} />
      <PwaPrompts />
      <StorageWarning />
      {locked && <LockScreen />}
    </div>
  );
}
