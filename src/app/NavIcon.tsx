import {
  Bell,
  Clock,
  FileText,
  LayoutDashboard,
  MoreHorizontal,
  Package,
  Receipt,
  RefreshCw,
  Settings,
  ShoppingCart,
  UserCog,
  Users,
} from 'lucide-react';
import type { NavIconKey } from './nav';

export interface NavIconProps {
  icon: NavIconKey;
  className?: string;
}

/** Maps nav icon keys to lucide icons. */
export function NavIcon({ icon, className = 'h-5 w-5' }: NavIconProps): JSX.Element {
  const map: Record<NavIconKey, JSX.Element> = {
    sell: <ShoppingCart className={className} aria-hidden="true" />,
    sales: <Receipt className={className} aria-hidden="true" />,
    stock: <Package className={className} aria-hidden="true" />,
    dashboard: <LayoutDashboard className={className} aria-hidden="true" />,
    alerts: <Bell className={className} aria-hidden="true" />,
    customers: <Users className={className} aria-hidden="true" />,
    shifts: <Clock className={className} aria-hidden="true" />,
    staff: <UserCog className={className} aria-hidden="true" />,
    settings: <Settings className={className} aria-hidden="true" />,
    sync: <RefreshCw className={className} aria-hidden="true" />,
    audit: <FileText className={className} aria-hidden="true" />,
    more: <MoreHorizontal className={className} aria-hidden="true" />,
  };
  return map[icon];
}
