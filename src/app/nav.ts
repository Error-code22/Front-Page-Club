/**
 * Navigation model for the app shell. Pure data + role filtering so it can be
 * unit-tested. Pages are enabled as features land (`ENABLED_PATHS`).
 */
import type { UserRole } from '@/types/db';

export type NavIconKey =
  | 'sell'
  | 'sales'
  | 'stock'
  | 'dashboard'
  | 'alerts'
  | 'customers'
  | 'shifts'
  | 'staff'
  | 'settings'
  | 'sync'
  | 'audit'
  | 'more';

export interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: NavIconKey;
  roles: UserRole[];
  /** Match path exactly (used by the index route). */
  end?: boolean;
  description: string;
}

export const ALL_ROLES: UserRole[] = ['cashier', 'manager', 'owner'];
export const MANAGER_ROLES: UserRole[] = ['manager', 'owner'];
export const OWNER_ROLES: UserRole[] = ['owner'];

export const NAV_ITEMS: NavItem[] = [
  {
    to: '/',
    label: 'Sell',
    icon: 'sell',
    roles: ALL_ROLES,
    end: true,
    description: 'Take orders and payments',
  },
  {
    to: '/sales',
    label: 'Sales history',
    shortLabel: 'Sales',
    icon: 'sales',
    roles: ALL_ROLES,
    description: 'Receipts, reprints and voids',
  },
  {
    to: '/stock',
    label: 'Stock',
    icon: 'stock',
    roles: ALL_ROLES,
    description: 'Products, restock, spoilage and stock counts',
  },
  {
    to: '/dashboard',
    label: 'Dashboard',
    icon: 'dashboard',
    roles: MANAGER_ROLES,
    description: 'Sales, profit, staff performance and alerts',
  },
  {
    to: '/alerts',
    label: 'Alerts',
    icon: 'alerts',
    roles: MANAGER_ROLES,
    description: 'Low and out of stock alerts',
  },
  {
    to: '/customers',
    label: 'Customers',
    icon: 'customers',
    roles: ALL_ROLES,
    description: 'Customer tabs, balances and payments',
  },
  {
    to: '/shifts',
    label: 'Shifts',
    icon: 'shifts',
    roles: ALL_ROLES,
    description: 'Open / close shift and cash-up',
  },
  {
    to: '/staff',
    label: 'Staff',
    icon: 'staff',
    roles: OWNER_ROLES,
    description: 'Team accounts, roles and deactivation',
  },
  {
    to: '/settings',
    label: 'Settings',
    icon: 'settings',
    roles: ALL_ROLES,
    description: 'Club, device and about',
  },
  {
    to: '/sync',
    label: 'Sync issues',
    icon: 'sync',
    roles: ALL_ROLES,
    description: 'Outbox queue, retries and export',
  },
  {
    to: '/audit',
    label: 'Audit log',
    icon: 'audit',
    roles: OWNER_ROLES,
    description: 'Who changed what',
  },
];

/**
 * Routes whose pages are implemented. Flip entries on as features land so the
 * shell never links to a missing page.
 */
const ENABLED_PATHS = new Set<string>([
  '/',
  '/stock',
  '/customers',
  '/shifts',
  '/sales',
  '/dashboard',
  '/alerts',
  '/settings',
  '/staff',
  '/sync',
  '/audit',
  '/more',
]);

export function isEnabled(to: string): boolean {
  return ENABLED_PATHS.has(to);
}

/** Role-allowed and implemented nav entries (excludes the More page itself). */
export function navItemsForRole(role: UserRole | null): NavItem[] {
  if (!role) return [];
  return NAV_ITEMS.filter((item) => item.roles.includes(role) && ENABLED_PATHS.has(item.to));
}

export interface BottomTab {
  to: string;
  label: string;
  icon: NavIconKey;
  end?: boolean;
}

/**
 * Mobile bottom tabs: Sell, Sales, Stock (when available for the role) + More.
 * Manager/owner extras (Dashboard, Alerts, Staff, Audit) live in More.
 */
export function bottomTabsForRole(role: UserRole | null): BottomTab[] {
  const items = navItemsForRole(role);
  const tabs: BottomTab[] = [];
  for (const path of ['/', '/sales', '/stock']) {
    const item = items.find((i) => i.to === path);
    if (item) {
      tabs.push({
        to: item.to,
        label: item.shortLabel ?? item.label,
        icon: item.icon,
        end: item.end,
      });
    }
  }
  tabs.push({ to: '/more', label: 'More', icon: 'more' });
  return tabs;
}
