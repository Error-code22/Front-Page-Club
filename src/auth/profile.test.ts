import { describe, expect, it } from 'vitest';
import type { ProfileRow } from '@/types/db';
import { profileFromRow } from './profile';

describe('profileFromRow', () => {
  it('maps the selected profiles row to the cached profile shape', () => {
    const row: ProfileRow = {
      id: 'user-1',
      full_name: 'Amina Owner',
      email: 'amina@example.com',
      phone: '+254700000000',
      role: 'owner',
      is_active: true,
      notify_low_stock: true,
      created_at: '2026-01-01T00:00:00.000Z',
    };

    expect(profileFromRow(row)).toEqual({
      userId: 'user-1',
      role: 'owner',
      fullName: 'Amina Owner',
      email: 'amina@example.com',
      isActive: true,
      notifyLowStock: true,
    });
  });

  it('keeps null email and inactive flags for a deactivated cashier', () => {
    const row: ProfileRow = {
      id: 'user-2',
      full_name: 'Brian Cashier',
      email: null,
      phone: null,
      role: 'cashier',
      is_active: false,
      notify_low_stock: false,
      created_at: '2026-01-02T00:00:00.000Z',
    };

    expect(profileFromRow(row)).toEqual({
      userId: 'user-2',
      role: 'cashier',
      fullName: 'Brian Cashier',
      email: null,
      isActive: false,
      notifyLowStock: false,
    });
  });
});
