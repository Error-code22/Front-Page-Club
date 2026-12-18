import { NavLink } from 'react-router-dom';
import type { UserRole } from '@/types/db';
import { bottomTabsForRole } from './nav';
import { NavIcon } from './NavIcon';

export interface BottomNavProps {
  role: UserRole | null;
  alertCount?: number;
}

/** Mobile bottom tab bar (< 1024px): Sell, Sales, Stock, More. */
export function BottomNav({ role, alertCount = 0 }: BottomNavProps): JSX.Element {
  const tabs = bottomTabsForRole(role);

  return (
    <nav
      aria-label="Main navigation"
      className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur lg:hidden"
    >
      <div className="mx-auto flex max-w-2xl items-stretch">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              `relative flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold transition-colors ${
                isActive ? 'text-brand' : 'text-muted hover:text-fg'
              }`
            }
          >
            <span className="relative">
              <NavIcon icon={tab.icon} className="h-5 w-5" />
              {tab.to === '/more' && alertCount > 0 && (
                <span className="absolute -right-2.5 -top-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold leading-none text-white">
                  {alertCount > 99 ? '99+' : alertCount}
                </span>
              )}
            </span>
            {tab.label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
