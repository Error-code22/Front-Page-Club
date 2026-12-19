import { Link, useOutletContext } from 'react-router-dom';
import { ChevronRight, FlaskConical } from 'lucide-react';
import { Badge, PageHeader } from '@/components';
import { useAuth } from '@/auth';
import { useDeviceId } from '@/db/hooks';
import { env } from '@/lib/env';
import { navItemsForRole, type NavItem } from './nav';
import { NavIcon } from './NavIcon';
import { LogoutButton } from './LogoutButton';

const GROUPS: { title: string; paths: string[] }[] = [
  {
    title: 'Operations',
    paths: ['/sales', '/stock', '/customers', '/shifts', '/alerts', '/dashboard'],
  },
  { title: 'Administration', paths: ['/staff', '/audit'] },
  { title: 'App & device', paths: ['/settings', '/sync'] },
];

export interface MoreOutletContext {
  alertCount?: number;
}

/** Mobile "More" hub: every role-allowed page, profile summary and logout. */
export function MorePage(): JSX.Element {
  const outletCtx = useOutletContext<MoreOutletContext | undefined>();
  const alertCount = outletCtx?.alertCount ?? 0;
  const { profile } = useAuth();
  const deviceId = useDeviceId();
  const items = navItemsForRole(profile?.role ?? null);
  const role = profile?.role ?? 'cashier';
  const roleColor = role === 'owner' ? 'brand' : role === 'manager' ? 'blue' : 'gray';

  const itemFor = (path: string): NavItem | undefined => items.find((i) => i.to === path);
  const hasAnyGroupItem = GROUPS.some((g) => g.paths.some((p) => itemFor(p)));

  return (
    <div className="p-4 sm:p-6">
      <PageHeader title="More" subtitle="Everything else in Front Page Club" />

      <section className="rounded-2xl border border-border bg-surface p-4">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-3 text-base font-bold text-fg">
            {(profile?.fullName ?? 'Staff')
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((p) => p[0] ?? '')
              .join('')
              .toUpperCase() || '?'}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-bold text-fg">{profile?.fullName ?? 'Staff'}</p>
            {profile?.email && <p className="truncate text-xs text-muted">{profile.email}</p>}
            <div className="mt-1 flex items-center gap-2">
              <Badge color={roleColor}>{role}</Badge>
              {deviceId && <span className="text-[11px] text-muted">Device {deviceId}</span>}
            </div>
          </div>
        </div>
      </section>

      {hasAnyGroupItem && (
        <div className="mt-4 space-y-5">
          {GROUPS.map((group) => {
            const groupItems = group.paths
              .map((path) => itemFor(path))
              .filter((item): item is NavItem => Boolean(item));
            if (groupItems.length === 0) return null;
            return (
              <section key={group.title}>
                <h2 className="px-1 pb-2 text-xs font-semibold uppercase tracking-wide text-muted">
                  {group.title}
                </h2>
                <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
                  {groupItems.map((item) => (
                    <Link
                      key={item.to}
                      to={item.to}
                      className="flex min-h-tap items-center gap-3 px-4 py-3 hover:bg-surface-2"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-brand">
                        <NavIcon icon={item.icon} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-fg">{item.label}</span>
                          {item.to === '/alerts' && alertCount > 0 && (
                            <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-danger px-1.5 text-[11px] font-bold leading-none text-white">
                              {alertCount > 99 ? '99+' : alertCount}
                            </span>
                          )}
                        </span>
                        <span className="block truncate text-xs text-muted">
                          {item.description}
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                    </Link>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {env.isDev && (
        <div className="mt-5">
          <Link
            to="/dev/ui"
            className="flex min-h-tap items-center gap-3 rounded-2xl border border-dashed border-border bg-surface px-4 py-3 text-sm font-semibold text-muted hover:text-fg"
          >
            <FlaskConical className="h-5 w-5" aria-hidden="true" />
            Component gallery (dev only)
          </Link>
        </div>
      )}

      <div className="mt-6">
        <LogoutButton variant="secondary" fullWidth />
        <p className="mt-3 text-center text-[11px] text-muted">Front Page Club v{env.appVersion}</p>
      </div>
    </div>
  );
}
