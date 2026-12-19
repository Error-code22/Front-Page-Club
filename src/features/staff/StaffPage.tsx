/**
 * Staff management (owner only).
 * Lists profiles from Supabase, creates staff via the `create-staff` edge
 * function, changes role / activates-deactivates via `profiles` update, and
 * offers a password-reset link via `supabase.auth.resetPasswordForEmail`.
 * All writes are online-only with clear offline messages.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, Save, ShieldAlert, UserPlus } from 'lucide-react';
import { Badge, Button, EmptyState, Modal, PageHeader, SearchBox, useToast } from '@/components';
import { useAuth } from '@/auth';
import { supabase } from '@/lib/supabase';
import { friendlyError, withTimeout } from '@/lib/errors';
import { formatDateNairobi } from '@/lib/time';
import type { ProfileRow } from '@/types/db';
import type { UserRole } from '@/types/db';

const STAFF_ROLES: Array<[UserRole, string]> = [
  ['owner', 'Owner'],
  ['manager', 'Manager'],
  ['cashier', 'Cashier'],
];

const ROLE_COLOR: Record<
  UserRole,
  'gray' | 'green' | 'amber' | 'red' | 'blue' | 'purple' | 'brand'
> = {
  owner: 'purple',
  manager: 'blue',
  cashier: 'gray',
};

function offlineMessage(): string {
  return "You're offline — staff changes need an internet connection.";
}

export function StaffPage(): JSX.Element {
  const { isOwner, role, profile } = useAuth();
  const { show } = useToast();
  const [profiles, setProfiles] = useState<ProfileRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [resetting, setResetting] = useState<Record<string, boolean>>({});
  const cancelledRef = useRef(false);
  const selfId = profile?.userId ?? null;

  // ---------- fetch profiles ----------
  useEffect(() => {
    cancelledRef.current = false;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const { data, error: err } = await supabase.from('profiles').select('*').order('full_name');
        if (cancelledRef.current) return;
        if (err) {
          setError(friendlyError(err, role));
          setProfiles([]);
        } else {
          setProfiles(data ?? []);
        }
      } catch (thrown) {
        if (cancelledRef.current) return;
        setError(friendlyError(thrown, role));
        setProfiles([]);
      } finally {
        if (!cancelledRef.current) setLoading(false);
      }
    })();
    return () => {
      cancelledRef.current = true;
    };
  }, [role]);

  const list = useMemo(() => profiles ?? [], [profiles]);
  const visible = useMemo(() => {
    if (!search) return list;
    const term = search.toLowerCase();
    return list.filter(
      (r) =>
        r.full_name.toLowerCase().includes(term) ||
        (r.email ?? '').toLowerCase().includes(term) ||
        (r.phone ?? '').toLowerCase().includes(term),
    );
  }, [list, search]);

  const ownerCount = list.filter((p) => p.role === 'owner' && p.is_active).length;

  const clearSaving = useCallback((id: string) => {
    setSaving((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const clearResetting = useCallback((id: string) => {
    setResetting((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const handleToggleActive = async (row: ProfileRow) => {
    if (!navigator.onLine) {
      show(offlineMessage(), 'warning');
      return;
    }
    const target = !row.is_active;
    const confirmMsg = target
      ? `Reactivate ${row.full_name}?`
      : `Deactivate ${row.full_name}? They will no longer be able to sign in.`;
    if (!window.confirm(confirmMsg)) return;
    setSaving((prev) => ({ ...prev, [row.id]: true }));
    try {
      const { error: err } = await supabase
        .from('profiles')
        .update({ is_active: target })
        .eq('id', row.id);
      if (err) {
        show(friendlyError(err, role), 'error');
      } else {
        show(`${row.full_name} ${target ? 'reactivated' : 'deactivated'}.`, 'success');
        setProfiles((cur) =>
          cur ? cur.map((p) => (p.id === row.id ? { ...p, is_active: target } : p)) : cur,
        );
      }
    } catch (thrown) {
      show(friendlyError(thrown, role), 'error');
    } finally {
      clearSaving(row.id);
    }
  };

  const handleRoleChange = async (row: ProfileRow, nextRole: UserRole) => {
    if (!navigator.onLine) {
      show(offlineMessage(), 'warning');
      return;
    }
    if (nextRole === row.role) return;
    const isDemotingOwner = row.role === 'owner' && nextRole !== 'owner';
    if (isDemotingOwner && ownerCount <= 1) {
      show('You cannot demote the last active owner. Make someone else an owner first.', 'error');
      return;
    }
    if (
      isDemotingOwner &&
      !window.confirm('Demoting an owner removes their full access. Are you sure?')
    ) {
      return;
    }
    setSaving((prev) => ({ ...prev, [row.id]: true }));
    try {
      const { error: err } = await supabase
        .from('profiles')
        .update({ role: nextRole })
        .eq('id', row.id);
      if (err) {
        show(friendlyError(err, role), 'error');
      } else {
        show(`${row.full_name} is now a ${nextRole}.`, 'success');
        setProfiles((cur) =>
          cur ? cur.map((p) => (p.id === row.id ? { ...p, role: nextRole } : p)) : cur,
        );
      }
    } catch (thrown) {
      show(friendlyError(thrown, role), 'error');
    } finally {
      clearSaving(row.id);
    }
  };

  const handleResetPassword = async (row: ProfileRow) => {
    if (!navigator.onLine) {
      show(offlineMessage(), 'warning');
      return;
    }
    if (!row.email) {
      show(`${row.full_name} has no email on file.`, 'error');
      return;
    }
    setResetting((prev) => ({ ...prev, [row.id]: true }));
    try {
      const { error: err } = await withTimeout(
        supabase.auth.resetPasswordForEmail(row.email, {
          redirectTo: `${window.location.origin}/reset-password`,
        }),
      );
      if (err) {
        show(friendlyError(err, role), 'error');
      } else {
        show(`Password reset link sent to ${row.email}.`, 'success');
      }
    } catch (thrown) {
      show(friendlyError(thrown, role), 'error');
    } finally {
      clearResetting(row.id);
    }
  };

  // ---------- owner gate (rendered after all hooks) ----------
  if (!isOwner) {
    return (
      <div className="p-4 sm:p-6">
        <PageHeader title="Staff" />
        <div className="mt-6 flex flex-col items-center justify-center py-20 text-center">
          <ShieldAlert className="mx-auto h-12 w-12 text-danger" aria-hidden="true" />
          <h3 className="mt-3 text-lg font-bold text-fg">Staff management</h3>
          <p className="mt-1 text-sm text-muted">
            Only the owner can view and manage staff. Your role ({role ?? '—'}) does not have
            access.
          </p>
          <div className="mt-6">
            <Link
              to="/"
              className="min-h-tap inline-flex items-center gap-2 bg-brand text-brand-fg px-4 py-2 rounded-xl font-semibold text-sm"
            >
              Back to till
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-4 sm:p-6">
        <PageHeader title="Staff" />
        <div className="mt-6 flex flex-col items-center justify-center py-20">
          <p className="text-sm text-muted">Loading staff…</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 sm:p-6">
        <PageHeader title="Staff" />
        <div className="mt-6 rounded-xl border border-danger/20 bg-danger/10 p-4 text-danger text-sm">
          {error}
        </div>
        <div className="mt-4">
          <Button onClick={() => window.location.reload()} variant="secondary">
            Try again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title="Staff"
        subtitle={`${list.length} team member${list.length === 1 ? '' : 's'}`}
        actions={
          <Button
            onClick={() => setCreating(true)}
            leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
          >
            Add staff
          </Button>
        }
      />
      {error && (
        <div className="mt-4 rounded-xl border border-danger/20 bg-danger/10 p-3 text-danger text-sm">
          {error}
        </div>
      )}
      <div className="mt-4">
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder="Search name or email…"
          aria-label="Search staff"
        />
      </div>
      {list.length === 0 ? (
        <EmptyState
          title="No staff yet"
          description="Add your first team member to get started."
          action={
            <Button
              onClick={() => setCreating(true)}
              leftIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
            >
              Add staff
            </Button>
          }
        />
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10">
                <th className="text-xs text-muted pb-3">Name</th>
                <th className="text-xs text-muted pb-3">Email</th>
                <th className="text-xs text-muted pb-3">Phone</th>
                <th className="text-xs text-muted pb-3">Role</th>
                <th className="text-xs text-muted pb-3">Status</th>
                <th className="text-xs text-muted pb-3 text-right">Joined</th>
                <th className="text-xs text-muted pb-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const isSelf = row.id === selfId;
                const lastOwner = row.role === 'owner' && row.is_active && ownerCount <= 1;
                const canDemote = !(lastOwner && row.role === 'owner');
                const canDeactivate = !(lastOwner && row.is_active);
                return (
                  <tr key={row.id} className="border-b border-white/10">
                    <td className="py-3">
                      <div className="font-semibold text-fg">{row.full_name}</div>
                      {row.phone && <div className="text-[11px] text-muted">{row.phone}</div>}
                    </td>
                    <td className="py-3 text-muted">
                      {row.email ?? <span className="text-muted">—</span>}
                    </td>
                    <td className="py-3 text-muted">{row.phone ?? '—'}</td>
                    <td className="py-3">
                      <Badge color={ROLE_COLOR[row.role]} size="sm">
                        {row.role}
                      </Badge>
                    </td>
                    <td className="py-3">
                      <Badge color={row.is_active ? 'green' : 'red'} size="sm">
                        {row.is_active ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="py-3 text-right text-muted text-sm">
                      {formatDateNairobi(row.created_at)}
                    </td>
                    <td className="py-3 text-right">
                      <div className="flex items-center gap-1">
                        {!isSelf && canDemote && (
                          <select
                            value={row.role}
                            onChange={(e) => handleRoleChange(row, e.target.value as UserRole)}
                            disabled={saving[row.id]}
                            className="min-h-tap pl-2 pr-2 py-1 rounded-lg border border-border bg-surface-2 text-fg text-xs focus:border-brand focus:outline-none"
                          >
                            {STAFF_ROLES.map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        )}
                        {!isSelf && canDeactivate && (
                          <Button
                            variant={row.is_active ? 'danger' : 'ghost'}
                            size="sm"
                            onClick={() => handleToggleActive(row)}
                            disabled={saving[row.id]}
                            loading={saving[row.id]}
                            aria-label={
                              row.is_active
                                ? `Deactivate ${row.full_name}`
                                : `Reactivate ${row.full_name}`
                            }
                          >
                            {row.is_active ? 'Deactivate' : 'Reactivate'}
                          </Button>
                        )}
                        {row.email && !resetting[row.id] && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleResetPassword(row)}
                            disabled={resetting[row.id]}
                            loading={resetting[row.id]}
                            aria-label={`Reset password for ${row.full_name}`}
                            leftIcon={<Mail className="h-3 w-3" aria-hidden="true" />}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {ownerCount <= 1 && (
        <div className="mt-4 rounded-xl border border-amber/20 bg-amber/10 p-3 text-amber text-sm">
          <p className="font-semibold">Only one active owner remains.</p>
          <p className="mt-1 text-xs">
            You cannot demote or deactivate the last active owner. Make someone else an owner first.
          </p>
        </div>
      )}
      <Modal open={creating} onClose={() => setCreating(false)} title="Add staff member" size="md">
        <CreateStaffSheet onClose={() => setCreating(false)} onCreated={() => setCreating(false)} />
      </Modal>
    </div>
  );
}

/**
 * Create staff form — calls the `create-staff` edge function.
 * Body: { email, password, full_name, phone?, role }
 */
interface CreateStaffSheetProps {
  onClose: () => void;
  onCreated: () => void;
}

function CreateStaffSheet({ onClose, onCreated }: CreateStaffSheetProps): JSX.Element | null {
  const { role } = useAuth();
  const { show } = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [staffRole, setStaffRole] = useState<UserRole>('cashier');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setErr(null);
    const trimmedEmail = email.trim();
    const trimmedName = fullName.trim();
    const trimmedPhone = phone.trim() || null;
    const pwError = validatePasswordLen(password);
    if (pwError) {
      setErr(pwError);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErr('Enter a valid email address.');
      return;
    }
    if (!trimmedName) {
      setErr("Enter the staff member's name.");
      return;
    }
    setBusy(true);
    try {
      const { error: invokeError } = await supabase.functions.invoke('create-staff', {
        body: {
          email: trimmedEmail,
          password,
          full_name: trimmedName,
          phone: trimmedPhone,
          role: staffRole,
        },
      });
      if (invokeError) {
        setErr(friendlyError(invokeError, role));
        setBusy(false);
        return;
      }
      show(`${trimmedName} created as a ${staffRole}.`, 'success');
      onCreated();
      onClose();
      setEmail('');
      setPassword('');
      setFullName('');
      setPhone('');
      setStaffRole('cashier');
    } catch (thrown) {
      setErr(friendlyError(thrown, role));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label htmlFor="create-email" className="text-sm font-medium text-fg">
            Email
          </label>
          <input
            id="create-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
            className="min-h-tap w-full rounded-xl border border-border bg-surface-2 px-4 text-base text-fg placeholder:text-muted focus:border-brand focus:outline-none"
            placeholder="you@example.com"
          />
        </div>
        <div className="space-y-2">
          <label htmlFor="create-password" className="text-sm font-medium text-fg">
            Temporary password
          </label>
          <input
            id="create-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
            className="min-h-tap w-full rounded-xl border border-border bg-surface-2 px-4 text-base text-fg placeholder:text-muted focus:border-brand focus:outline-none"
            placeholder="At least 8 characters"
          />
          <p className="text-xs text-muted">The staff member can reset it later.</p>
        </div>
      </div>
      <div className="space-y-2">
        <label htmlFor="create-name" className="text-sm font-medium text-fg">
          Full name
        </label>
        <input
          id="create-name"
          type="text"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          disabled={busy}
          className="min-h-tap w-full rounded-xl border border-border bg-surface-2 px-4 text-base text-fg placeholder:text-muted focus:border-brand focus:outline-none"
          placeholder="Amina Owner"
        />
      </div>
      <div className="space-y-2">
        <label htmlFor="create-phone" className="text-sm font-medium text-fg">
          Phone (optional)
        </label>
        <input
          id="create-phone"
          type="tel"
          inputMode="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          disabled={busy}
          className="min-h-tap w-full rounded-xl border border-border bg-surface-2 px-4 text-base text-fg placeholder:text-muted focus:border-brand focus:outline-none"
          placeholder="+254 700 000 000"
        />
      </div>
      <div className="space-y-2">
        <label htmlFor="create-role" className="text-sm font-medium text-fg">
          Role
        </label>
        <select
          id="create-role"
          value={staffRole}
          onChange={(e) => setStaffRole(e.target.value as UserRole)}
          disabled={busy}
          className="min-h-tap w-full rounded-xl border border-border bg-surface-2 px-4 text-base text-fg focus:border-brand focus:outline-none"
        >
          {STAFF_ROLES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {err && (
        <p role="alert" className="text-sm font-medium text-danger">
          {err}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={busy}
          loading={busy}
          leftIcon={<Save className="h-4 w-4" aria-hidden="true" />}
        >
          Create account
        </Button>
      </div>
    </form>
  );
}

function validatePasswordLen(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters.';
  return null;
}
