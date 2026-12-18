// Owner guard for Edge Functions.
// Verifies the caller's JWT, then reads their own profile with that token so RLS
// decides what they may see. Only an active owner may continue.

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { jsonResponse } from './cors.ts';
import { createUserClient } from './supabase.ts';

export interface OwnerCheckOk {
  userId: string;
}

export type OwnerCheckResult = ({ ok: true } & OwnerCheckOk) | { ok: false; response: Response };

interface ProfileRoleRow {
  role: string | null;
  is_active: boolean | null;
}

function deny(status: number, message: string): OwnerCheckResult {
  return { ok: false, response: jsonResponse({ error: message }, status) };
}

export async function requireOwner(
  req: Request,
  admin: SupabaseClient,
): Promise<OwnerCheckResult> {
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return deny(401, 'Not signed in.');

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return deny(401, 'Not signed in.');

  const { data: userData, error: userError } = await admin.auth.getUser(token);
  if (userError || !userData.user) return deny(401, 'Not signed in.');

  let userClient: SupabaseClient;
  try {
    userClient = createUserClient(authHeader);
  } catch {
    // Missing env config — do not echo the variable name or any secret.
    console.error('[auth] user client is not configured');
    return deny(500, 'Server is not configured.');
  }

  const { data, error } = await userClient
    .from('profiles')
    .select('role, is_active')
    .eq('id', userData.user.id)
    .single();

  const profile = data as ProfileRoleRow | null;
  if (error || !profile || profile.role !== 'owner' || profile.is_active !== true) {
    return deny(403, 'Only an active owner can do this.');
  }

  return { ok: true, userId: userData.user.id };
}
