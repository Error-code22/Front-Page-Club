import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { AppError, friendlyError, isNetworkError, withTimeout } from '@/lib/errors';
import type { ProfileRow } from '@/types/db';
import type { CachedProfile } from '@/types/domain';

/** Columns read from `profiles` for the signed-in user (never selects secrets). */
export const PROFILE_COLUMNS = 'id, full_name, email, phone, role, is_active, notify_low_stock';

const PROFILE_TIMEOUT_MS = 15_000;

const profileRowSchema = z.object({
  id: z.string().min(1),
  full_name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  role: z.enum(['owner', 'manager', 'cashier']),
  is_active: z.boolean(),
  notify_low_stock: z.boolean(),
});

/** Shape of the selected profile row (everything in ProfileRow except created_at). */
export type ProfileSelectRow = Omit<ProfileRow, 'created_at'>;

/** Map a validated profiles row to the locally cached profile shape. */
export function profileFromRow(row: ProfileSelectRow): CachedProfile {
  return {
    userId: row.id,
    role: row.role,
    fullName: row.full_name,
    email: row.email,
    isActive: row.is_active,
    notifyLowStock: row.notify_low_stock,
  };
}

/**
 * Fetch the signed-in user's profile from Supabase (15 s timeout). Throws an
 * AppError with a friendly message on transport/PostgREST/validation failure.
 * Callers decide whether a cached profile can be used as a fallback.
 */
export async function fetchProfile(userId: string): Promise<CachedProfile> {
  let result: { data: unknown; error: unknown };
  try {
    result = await withTimeout(
      supabase
        .from('profiles')
        .select(PROFILE_COLUMNS)
        .eq('id', userId)
        .single(),
      PROFILE_TIMEOUT_MS,
    );
  } catch (error) {
    throw new AppError(
      friendlyError(error, 'owner'),
      isNetworkError(error) ? 'OFFLINE' : 'UNKNOWN',
    );
  }

  if (result.error) {
    throw new AppError(
      friendlyError(result.error, 'owner'),
      isNetworkError(result.error) ? 'OFFLINE' : 'UNKNOWN',
    );
  }

  const parsed = profileRowSchema.safeParse(result.data);
  if (!parsed.success) {
    throw new AppError('Your profile could not be loaded. Please contact the owner.', 'UNKNOWN');
  }

  return profileFromRow(parsed.data);
}
