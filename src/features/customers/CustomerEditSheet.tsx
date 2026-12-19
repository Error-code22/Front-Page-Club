/**
 * Edit a customer (name, phone, notes). Manager/owner only — online-only
 * via `from('customers').update(...)`. Dexie is updated optimistically after
 * the server accepts the change.
 */
import { useState } from 'react';
import { Button, Sheet, useToast } from '@/components';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { db } from '@/db/dexie';
import { useAuth } from '@/auth';
import { z } from 'zod';
import type { CustomerRow } from '@/types/db';

const editSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required.'),
  phone: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\+?[\d\s\-()]{6,}$/.test(v), {
      message: 'Enter a valid phone number.',
    }),
  notes: z.string().optional(),
});

type EditForm = z.infer<typeof editSchema>;

interface CustomerEditSheetProps {
  open: boolean;
  onClose: () => void;
  customer: CustomerRow;
  onSaved: () => void;
}

export function CustomerEditSheet({
  open,
  onClose,
  customer,
  onSaved,
}: CustomerEditSheetProps): JSX.Element {
  const { role } = useAuth();
  const toast = useToast();
  const canWrite = role === 'owner' || role === 'manager';
  const [form, setForm] = useState<EditForm>({
    name: customer.name,
    phone: customer.phone ?? '',
    notes: customer.notes ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleChange = (field: keyof EditForm, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setError(null);
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!canWrite) {
      toast.error('Only a manager or owner can edit customers.');
      return;
    }
    if (!navigator.onLine) {
      setError("You're offline — this needs internet.");
      return;
    }
    const parsed = editSchema.safeParse(form);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid customer details.');
      return;
    }
    const { name, phone, notes } = parsed.data;
    setSaving(true);
    try {
      const { error: err } = await supabase
        .from('customers')
        .update({ name, phone: phone || null, notes: notes || null })
        .eq('id', customer.id);
      if (err) throw err;
      await db.customers.put({
        ...customer,
        name,
        phone: phone || null,
        notes: notes || null,
      });
      toast.success('Customer updated.');
      onSaved();
      onClose();
    } catch (err) {
      setError(friendlyError(err, role));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Edit customer">
      <form onSubmit={handleSave} className="space-y-4">
        {!canWrite && (
          <div className="p-3 rounded-xl border border-amber/30 bg-amber/50 text-amber-700 dark:text-amber-300 text-sm">
            Edit is reserved for managers and owners.
          </div>
        )}
        <div className="space-y-1">
          <label className="block text-xs text-muted">
            Customer name <span className="text-danger">*</span>
          </label>
          <input
            disabled={!canWrite}
            value={form.name}
            onChange={(e) => handleChange('name', e.target.value)}
            className="min-h-tap w-full pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none disabled:bg-surface-2 disabled:opacity-70"
          />
        </div>
        <div className="space-y-1">
          <label className="block text-xs text-muted">Phone</label>
          <input
            disabled={!canWrite}
            type="tel"
            value={form.phone}
            onChange={(e) => handleChange('phone', e.target.value)}
            placeholder="+254 7XX XXX XXX"
            className="min-h-tap w-full pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none disabled:bg-surface-2 disabled:opacity-70"
          />
        </div>
        <div className="space-y-1">
          <label className="block text-xs text-muted">Notes</label>
          <textarea
            disabled={!canWrite}
            value={form.notes}
            onChange={(e) => handleChange('notes', e.target.value)}
            rows={2}
            className="min-h-[88px] w-full pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none disabled:bg-surface-2 disabled:opacity-70"
          />
        </div>
        {error && <p className="text-xs text-danger">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={!canWrite || saving}>
            Cancel
          </Button>
          <Button disabled={!canWrite || saving} type="submit">
            Save
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
