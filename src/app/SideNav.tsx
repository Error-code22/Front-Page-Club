import { Link, NavLink } from 'react-router-dom';
import { APP_NAME, env } from '@/lib/env';
import { useSettings } from '@/db/hooks';
import type { UserRole } from '@/types/db';
import { navItemsForRole } from './nav';
import { NavIcon } from './NavIcon';

export interface SideNavProps {
  role: UserRole | null;
  alertCount?: number;
}

/** Desktop side navigation (≥ 1024px). */
export function SideNav({ role, alertCount = 0 }: SideNavProps): JSX.Element {
  const settings = useSettings();
  const items = navItemsForRole(role);
  const clubName = settings.clubName || APP_NAME;

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-surface lg:flex">
      <div className="flex h-14 items-center gap-2 border-b border-border px-4">
        <img
          src="/brand/logo.png"
          alt=""
          width={512}
          height={465}
          draggable={false}
          className="h-9 w-9 shrink-0 object-contain"
        />
        <span className="truncate text-base font-bold tracking-tight text-fg">{clubName}</span>
      </div>

      <nav aria-label="Main navigation" className="flex-1 space-y-1 overflow-y-auto p-3">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `relative flex min-h-tap items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors ${
                isActive ? 'bg-brand/15 text-brand' : 'text-muted hover:bg-surface-2 hover:text-fg'
              }`
            }
          >
            <NavIcon icon={item.icon} />
            <span className="flex-1">{item.label}</span>
            {item.to === '/alerts' && alertCount > 0 && (
              <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-danger px-1.5 text-[11px] font-bold leading-none text-white">
                {alertCount > 99 ? '99+' : alertCount}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-border p-3">
        <NavLink
          to="/more"
          className={({ isActive }) =>
            `flex min-h-tap items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors ${
              isActive ? 'bg-brand/15 text-brand' : 'text-muted hover:bg-surface-2 hover:text-fg'
            }`
          }
        >
          <NavIcon icon="more" />
          <span className="flex-1">More</span>
        </NavLink>
        <p className="px-3 pt-2 text-[11px] text-muted">
          <Link to="/more" className="hover:text-fg">
            Front Page Club v{env.appVersion}
          </Link>
        </p>
      </div>
    </aside>
  );
}
