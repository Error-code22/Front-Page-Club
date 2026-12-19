/**
 * Customers list + add customer.
 * All roles can view and add customers. Reads from Dexie `customers` (offline
 * capable); balances are cached from `get_customer_balances` and shown with a
 * staleness hint. Adding a customer works offline via `enqueueAddCustomer`.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, EmptyState, PageHeader, SearchBox, Sheet, useToast } from '@/components';
import { useCustomers } from '@/db/hooks';
import { formatKES } from '@/lib/money';
import { useAuth } from '@/auth';
import { enqueueAddCustomer } from '@/sync';
import { friendlyError } from '@/lib/errors';
import { z } from 'zod';
import { useOnline } from './useOnline';
import { balanceView } from './customerHelpers';
import { readCustomerBalancesCache, refreshCustomerBalances } from './balances';
import type { CustomerBalance } from './balances';
import type { CustomerRow } from '@/types/db';

const addCustomerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required.'),
  phone: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\+?[\d\s\-()]{6,}$/.test(v), {
      message: 'Enter a valid phone number.',
    }),
});

export function CustomersPage(): JSX.Element {
  const { role } = useAuth();
  const online = useOnline();
  const toast = useToast();
  const customersRaw = useCustomers();
  const customers: CustomerRow[] = useMemo(() => customersRaw ?? [], [customersRaw]);

  const [search, setSearch] = useState('');
  const [balances, setBalances] = useState<CustomerBalance[]>([]);
  const [balanceError, setBalanceError] = useState<string | null>(null);

  const [openAdd, setOpenAdd] = useState(false);
  const [addName, setAddName] = useState('');
  const [addPhone, setAddPhone] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  // ---------- balances ----------
  const loadBalances = useCallback(async () => {
    setBalanceError(null);
    try {
      const rows = online
        ? await refreshCustomerBalances()
        : await readCustomerBalancesCache();
      setBalances(rows);
    } catch (err) {
      setBalanceError(friendlyError(err, role));
      if (online) {
        // Fall back to cache so the page is never blank.
        const cached = await readCustomerBalancesCache();
        setBalances(cached);
      }
    }
  }, [online, role]);

  useEffect(() => {
    void loadBalances();
  }, [loadBalances]);

  const balanceByCustomer = useMemo(
    () => new Map(balances.map((b) => [b.customerId, b])),
    [balances],
  );

  // ---------- filtered list ----------
  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return customers.filter((c) => {
      const haystack = `${c.name} ${c.phone ?? ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [customers, search]);

  // ---------- add customer ----------
  const handleAddChange = (field: 'name' | 'phone', value: string) => {
    if (field === 'name') setAddName(value);
    else setAddPhone(value);
    setAddError(null);
  };

  const handleAddSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = addCustomerSchema.safeParse({ name: addName, phone: addPhone || undefined });
    if (!parsed.success) {
      setAddError(parsed.error.issues[0]?.message ?? 'Invalid customer details.');
      return;
    }
    const { name, phone } = parsed.data;
    const duplicate = customers.some((c) => c.name.toLowerCase() === name.trim().toLowerCase());
    if (duplicate) {
      setAddError(`A customer named "${name}" already exists.`);
      return;
    }
    setAdding(true);
    try {
      await enqueueAddCustomer(name, phone || null);
      setAddName('');
      setAddPhone('');
      setOpenAdd(false);
      toast.success(
        online ? 'Customer added.' : 'Customer saved locally — will sync when you’re back online.',
      );
    } catch (err) {
      setAddError(friendlyError(err, role));
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title="Customers"
        subtitle={online ? undefined : 'Offline — showing cached customers and balances'}
        actions={
          <Button onClick={() => setOpenAdd(true)}>Add customer</Button>
        }
      />

      {balanceError && (
        <div className="mt-3 p-3 rounded-xl border border-amber/30 bg-amber/50 text-amber-700 dark:text-amber-300 text-sm">
          {balanceError}
        </div>
      )}

      <div className="mt-4">
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder="Search by name or phone"
          aria-label="Search customers"
        />
      </div>

      <div className="mt-4">
        {filtered.length === 0 ? (
          <EmptyState
            title="No customers"
            description="There are no customers yet. Add your first customer to start taking tabs."
            action={
              <Button onClick={() => setOpenAdd(true)}>Add customer</Button>
            }
          />
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10">
                <th className="text-xs text-muted pb-3">Customer</th>
                <th className="text-xs text-muted pb-3">Phone</th>
                <th className="text-xs text-muted pb-3 text-right">Balance</th>
                <th className="text-xs text-muted pb-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => {
                const balance = balanceByCustomer.get(c.id);
                const balanceCents = balance?.balanceCents ?? 0;
                const view = balanceView(balanceCents);
                const hasBalance = balanceCents !== 0;
                return (
                  <tr key={c.id} className="border-b border-white/10">
                    <td className="py-3">
                      <Link
                        to={`/customers/${c.id}`}
                        className="font-semibold text-fg block hover:text-brand"
                      >
                        {c.name}
                      </Link>
                      {c.notes && <div className="text-[11px] text-muted">{c.notes}</div>}
                    </td>
                    <td className="py-3 text-muted">{c.phone ?? '—'}</td>
                    <td className="py-3 text-right num">
                      <span className={`font-semibold ${view.color === 'gray' ? 'text-muted' : `text-${view.color}-600 dark:text-${view.color}-400`}`}>
                        {hasBalance ? formatKES(balanceCents) : '—'}
                      </span>
                      {balance && !online && (
                        <span className="text-xs text-muted ml-1">(cached)</span>
                      )}
                    </td>
                    <td className="py-3">
                      <Badge
                        color={c.is_active ? 'green' : 'gray'}
                        size="sm"
                      >
                        {c.is_active ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Add customer sheet */}
      <Sheet open={openAdd} onClose={() => setOpenAdd(false)} title="Add customer">
        <form onSubmit={handleAddSubmit} className="space-y-4">
          <div className="space-y-1">
            <label className="block text-xs text-muted">Customer name <span className="text-danger">*</span></label>
            <input
              type="text"
              value={addName}
              onChange={(e) => handleAddChange('name', e.target.value)}
              className="min-h-tap w-full pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
              autoFocus
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs text-muted">Phone (optional)</label>
            <input
              type="tel"
              value={addPhone}
              onChange={(e) => handleAddChange('phone', e.target.value)}
              placeholder="+254 7XX XXX XXX"
              className="min-h-tap w-full pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
            />
          </div>
          {addError && <p className="text-xs text-danger">{addError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOpenAdd(false)}>
              Cancel
            </Button>
            <Button disabled={adding} type="submit">
              Add customer
            </Button>
          </div>
        </form>
      </Sheet>
    </div>
  );
}
