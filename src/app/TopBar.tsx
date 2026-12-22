import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, CloudOff, RefreshCw } from 'lucide-react';
import { Badge } from '@/components';
import { useAuth } from '@/auth';
import { useSettings } from '@/db/hooks';
import { useSyncStatus } from '@/sync';
import { APP_NAME } from '@/lib/env';
import { timeAgo } from '@/lib/time';
import { isEnabled } from './nav';
import { LogoutButton } from './LogoutButton';

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase() || '?';
}

function SyncPill(): JSX.Element {
  const { online, syncing, pendingCount, failedCount, unsyncedSalesCount, lastSyncAt } =
    useSyncStatus();

  let tone = 'border-success/40 bg-success/15 text-success-600 dark:text-success-400';
  let label = 'Synced';
  let icon = <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />;

  if (!online) {
    tone = 'border-danger/40 bg-danger/15 text-danger';
    label = 'Offline';
    icon = <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />;
  } else if (syncing) {
    tone = 'border-border bg-surface-2 text-muted';
    label = 'Syncing…';
    icon = <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />;
  } else if (failedCount > 0) {
    tone = 'border-danger/40 bg-danger/15 text-danger';
    label = `${failedCount} failed`;
    icon = <span className="h-2 w-2 rounded-full bg-danger" aria-hidden="true" />;
  } else if (pendingCount > 0 || unsyncedSalesCount > 0) {
    const count = Math.max(pendingCount, unsyncedSalesCount);
    tone = 'border-warning/40 bg-warning/15 text-warning-600 dark:text-warning-400';
    label = `${count} to sync`;
    icon = <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />;
  }

  const lastSync = lastSyncAt ? `Last synced ${timeAgo(lastSyncAt)}` : 'Not synced yet';

  return (
    <Link
      to={isEnabled('/sync') ? '/sync' : '/more'}
      className={`inline-flex min-h-tap items-center gap-1.5 rounded-full border px-3 text-xs font-semibold leading-none transition-colors ${tone}`}
      aria-label={`Sync status: ${label}. ${lastSync}. Open sync issues.`}
      title={lastSync}
    >
      {icon}
      <span>{label}</span>
      {online &&
        !syncing &&
        failedCount === 0 &&
        pendingCount === 0 &&
        unsyncedSalesCount === 0 &&
        lastSyncAt && (
          <span className="hidden md:inline text-[11px] font-normal opacity-80">
            · {timeAgo(lastSyncAt)}
          </span>
        )}
    </Link>
  );
}

export function TopBar(): JSX.Element {
  const { profile } = useAuth();
  const settings = useSettings();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  const clubName = settings.clubName || APP_NAME;
  const name = profile?.fullName || 'Staff';
  const role = profile?.role ?? 'cashier';
  const roleColor = role === 'owner' ? 'brand' : role === 'manager' ? 'blue' : 'gray';

  return (
    <header className="safe-top sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-3 sm:px-6">
        <Link to="/" className="flex min-w-0 items-center gap-2" aria-label={`${clubName} — Sell`}>
          <img
            src="/brand/logo.png"
            alt=""
            width={512}
            height={465}
            draggable={false}
            className="h-9 w-9 shrink-0 object-contain"
          />
          <span className="truncate text-base font-bold tracking-tight text-fg">{clubName}</span>
        </Link>

        <div className="ml-auto flex items-center gap-2">
          <SyncPill />

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="flex min-h-tap items-center gap-2 rounded-xl px-1.5 text-fg hover:bg-surface-2"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-3 text-xs font-bold text-fg">
                {initialsOf(name)}
              </span>
              <span className="hidden max-w-[110px] truncate text-sm font-semibold sm:inline">
                {name}
              </span>
              <ChevronDown className="h-4 w-4 text-muted" aria-hidden="true" />
            </button>

            {menuOpen && (
              <>
                <button
                  type="button"
                  aria-label="Close user menu"
                  tabIndex={-1}
                  onClick={() => setMenuOpen(false)}
                  className="fixed inset-0 z-40 cursor-default"
                />
                <div
                  role="menu"
                  className="absolute right-0 z-50 mt-2 w-60 rounded-2xl border border-border bg-surface p-2 shadow-2xl"
                >
                  <div className="border-b border-border px-3 pb-3 pt-1">
                    <p className="truncate text-sm font-semibold text-fg">{name}</p>
                    {profile?.email && (
                      <p className="truncate text-xs text-muted">{profile.email}</p>
                    )}
                    <div className="mt-2">
                      <Badge color={roleColor}>{role}</Badge>
                    </div>
                  </div>

                  <nav className="py-1" role="none">
                    <Link
                      to="/more"
                      role="menuitem"
                      className="flex min-h-tap items-center rounded-xl px-3 text-sm font-medium text-fg hover:bg-surface-2"
                    >
                      More
                    </Link>
                    {isEnabled('/settings') && (
                      <Link
                        to="/settings"
                        role="menuitem"
                        className="flex min-h-tap items-center rounded-xl px-3 text-sm font-medium text-fg hover:bg-surface-2"
                      >
                        Settings
                      </Link>
                    )}
                    {isEnabled('/sync') && (
                      <Link
                        to="/sync"
                        role="menuitem"
                        className="flex min-h-tap items-center rounded-xl px-3 text-sm font-medium text-fg hover:bg-surface-2"
                      >
                        Sync issues
                      </Link>
                    )}
                  </nav>

                  <div className="border-t border-border pt-2">
                    <LogoutButton variant="ghost" fullWidth className="justify-start" />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
