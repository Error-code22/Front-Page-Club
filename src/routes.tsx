import { lazy } from 'react';
import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { LoginPage, RequireRole, ResetPasswordPage } from '@/auth';
import { SellPage } from '@/features/sell';
import { AppShell } from '@/app/AppShell';
import { MorePage } from '@/app/MorePage';
import { ALL_ROLES, MANAGER_ROLES, OWNER_ROLES } from '@/app/nav';

// Non-sell pages are code-split; the Sell route stays in the initial bundle.
const InventoryPage = lazy(() =>
  import('@/features/inventory').then((m) => ({ default: m.InventoryPage })),
);
const ProductFormPage = lazy(() =>
  import('@/features/inventory').then((m) => ({ default: m.ProductFormPage })),
);
const RestockPage = lazy(() =>
  import('@/features/inventory').then((m) => ({ default: m.RestockPage })),
);
const SpoilagePage = lazy(() =>
  import('@/features/inventory').then((m) => ({ default: m.SpoilagePage })),
);
const StocktakePage = lazy(() =>
  import('@/features/inventory').then((m) => ({ default: m.StocktakePage })),
);
const OpeningStockPage = lazy(() =>
  import('@/features/inventory').then((m) => ({ default: m.OpeningStockPage })),
);
const MovementsPage = lazy(() =>
  import('@/features/inventory').then((m) => ({ default: m.MovementsPage })),
);
const UiPage = lazy(() => import('@/dev/UiPage').then((m) => ({ default: m.UiPage })));

// Wave 2 (T7) — customers & shifts.
const CustomersPage = lazy(() =>
  import('@/features/customers').then((m) => ({ default: m.CustomersPage })),
);
const CustomerDetailPage = lazy(() =>
  import('@/features/customers').then((m) => ({ default: m.CustomerDetailPage })),
);
const ShiftsPage = lazy(() => import('@/features/shifts').then((m) => ({ default: m.ShiftsPage })));

// Wave 2 (T8) — sales history.
const SalesPage = lazy(() => import('@/features/sales').then((m) => ({ default: m.SalesPage })));

// Wave 3 (T9) — dashboard.
const DashboardPage = lazy(() =>
  import('@/features/dashboard').then((m) => ({ default: m.DashboardPage })),
);

// Wave 3 (T10) — alerts.
const AlertsPage = lazy(() =>
  import('@/features/alerts').then((m) => ({ default: m.AlertsPage })),
);

// Wave 2/3 (T11) — staff & settings.
const StaffPage = lazy(() => import('@/features/staff').then((m) => ({ default: m.StaffPage })));
const SettingsPage = lazy(() =>
  import('@/features/settings').then((m) => ({ default: m.SettingsPage })),
);
const SyncIssuesPage = lazy(() =>
  import('@/features/settings').then((m) => ({ default: m.SyncIssuesPage })),
);
const AuditLogPage = lazy(() =>
  import('@/features/settings').then((m) => ({ default: m.AuditLogPage })),
);

function EditProductRoute(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  if (!id) return <Navigate to="/stock" replace />;
  return <ProductFormPage productId={id} />;
}

function MovementsRoute(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  if (!id) return <Navigate to="/stock" replace />;
  return <MovementsPage productId={id} />;
}

function CustomerDetailRoute(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  if (!id) return <Navigate to="/customers" replace />;
  return <CustomerDetailPage customerId={id} />;
}

function managerOnly(element: JSX.Element): JSX.Element {
  return <RequireRole roles={MANAGER_ROLES}>{element}</RequireRole>;
}

function ownerOnly(element: JSX.Element): JSX.Element {
  return <RequireRole roles={OWNER_ROLES}>{element}</RequireRole>;
}

/** Route table — see docs/CONTRACTS.md §10 for the authoritative paths/roles. */
export function AppRoutes(): JSX.Element {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      <Route
        element={
          <RequireRole roles={ALL_ROLES}>
            <AppShell />
          </RequireRole>
        }
      >
        <Route index element={<SellPage />} />
        <Route path="more" element={<MorePage />} />

        <Route path="stock" element={<InventoryPage />} />
        <Route path="stock/new" element={managerOnly(<ProductFormPage />)} />
        <Route path="stock/:id/edit" element={managerOnly(<EditProductRoute />)} />
        <Route path="stock/restock" element={managerOnly(<RestockPage />)} />
        <Route path="stock/spoilage" element={managerOnly(<SpoilagePage />)} />
        <Route path="stock/count" element={managerOnly(<StocktakePage />)} />
        <Route path="stock/opening" element={managerOnly(<OpeningStockPage />)} />
        <Route path="stock/:id/movements" element={managerOnly(<MovementsRoute />)} />

        <Route path="customers" element={<CustomersPage />} />
        <Route path="customers/:id" element={<CustomerDetailRoute />} />
        <Route path="shifts" element={<ShiftsPage />} />
        <Route path="sales" element={<SalesPage />} />
        <Route path="dashboard" element={managerOnly(<DashboardPage />)} />
        <Route path="alerts" element={managerOnly(<AlertsPage />)} />

        <Route path="settings" element={<SettingsPage />} />
        <Route path="sync" element={<SyncIssuesPage />} />
        <Route path="staff" element={ownerOnly(<StaffPage />)} />
        <Route path="audit" element={ownerOnly(<AuditLogPage />)} />

        {import.meta.env.DEV && <Route path="dev/ui" element={<UiPage />} />}
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
