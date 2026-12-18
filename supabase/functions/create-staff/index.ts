// create-staff — owner-only staff creation.
//
// Verifies the caller is an active owner, creates a confirmed auth user with
// user_metadata.full_name (the DB trigger creates the profile as cashier), then
// sets the requested role/phone/full_name on that profile with the service-role
// client. If the profile cannot be set up, the auth user is removed again.

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { handleOptions, jsonResponse } from '../_shared/cors.ts';
import { requireOwner } from '../_shared/auth.ts';
import { createAdminClient } from '../_shared/supabase.ts';

type StaffRole = 'owner' | 'manager' | 'cashier';

interface StaffInput {
  email: string;
  password: string;
  fullName: string;
  phone: string | null;
  role: StaffRole;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;
const MAX_NAME_LENGTH = 120;
const MAX_PHONE_LENGTH = 30;
const MIN_PASSWORD_LENGTH = 8;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function isStaffRole(value: string): value is StaffRole {
  return value === 'owner' || value === 'manager' || value === 'cashier';
}

type ValidationResult = { ok: true; value: StaffInput } | { ok: false; message: string };

function validate(body: unknown): ValidationResult {
  const record = asRecord(body);
  if (!record) return { ok: false, message: 'Invalid JSON body.' };

  const email = typeof record.email === 'string' ? record.email.trim() : '';
  if (!email || email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
    return { ok: false, message: 'Enter a valid email address.' };
  }

  const password = typeof record.password === 'string' ? record.password : '';
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, message: 'Password must be at least 8 characters.' };
  }

  const fullName = typeof record.full_name === 'string' ? record.full_name.trim() : '';
  if (!fullName) return { ok: false, message: "Enter the staff member's name." };
  if (fullName.length > MAX_NAME_LENGTH) {
    return { ok: false, message: 'Name is too long (maximum 120 characters).' };
  }

  let phone: string | null = null;
  if (record.phone !== undefined && record.phone !== null) {
    if (typeof record.phone !== 'string') {
      return { ok: false, message: 'Enter a valid phone number.' };
    }
    const trimmed = record.phone.trim();
    if (trimmed.length > MAX_PHONE_LENGTH) {
      return { ok: false, message: 'Phone number is too long (maximum 30 characters).' };
    }
    phone = trimmed.length > 0 ? trimmed : null;
  }

  const role = typeof record.role === 'string' ? record.role : '';
  if (!isStaffRole(role)) {
    return { ok: false, message: 'Choose a role: owner, manager or cashier.' };
  }

  return { ok: true, value: { email, password, fullName, phone, role } };
}

function isExistingAccount(message: string, status: number | undefined): boolean {
  const lower = message.toLowerCase();
  return (
    status === 422 ||
    lower.includes('already') ||
    lower.includes('registered') ||
    lower.includes('exists')
  );
}

/** Sets role/phone/full_name; retries once if the profile trigger has not run yet. */
async function setProfile(
  admin: SupabaseClient,
  userId: string,
  input: StaffInput,
): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 300));

    const { data, error } = await admin
      .from('profiles')
      .update({ role: input.role, phone: input.phone, full_name: input.fullName })
      .eq('id', userId)
      .select('id');

    if (error) {
      console.error('[create-staff] profile update failed', { status: error.code ?? 'unknown' });
      return false;
    }

    const rows = (data ?? []) as { id: string }[];
    if (rows.length > 0) return true;
  }

  console.error('[create-staff] profile row missing after user creation');
  return false;
}

Deno.serve(async (req: Request): Promise<Response> => {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405);

  let admin: SupabaseClient;
  try {
    admin = createAdminClient();
  } catch {
    return jsonResponse({ error: 'Server is not configured.' }, 500);
  }

  const check = await requireOwner(req, admin);
  if (!check.ok) return check.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400);
  }

  const parsed = validate(body);
  if (!parsed.ok) return jsonResponse({ error: parsed.message }, 400);
  const input = parsed.value;

  const { data, error } = await admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: input.fullName },
  });

  if (error) {
    if (isExistingAccount(error.message, error.status)) {
      return jsonResponse({ error: 'A user with that email already exists.' }, 409);
    }
    console.error('[create-staff] auth create failed', {
      status: typeof error.status === 'number' ? error.status : 'unknown',
    });
    return jsonResponse({ error: 'Could not create the account. Please try again.' }, 400);
  }

  const userId = data.user?.id;
  if (!userId) {
    console.error('[create-staff] auth create returned no user');
    return jsonResponse({ error: 'Could not create the account. Please try again.' }, 500);
  }

  const profileReady = await setProfile(admin, userId, input);
  if (!profileReady) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) {
      console.error('[create-staff] rollback failed', {
        status: typeof deleteError.status === 'number' ? deleteError.status : 'unknown',
      });
    }
    return jsonResponse(
      { error: 'Could not set up the staff profile. The account was not created.' },
      500,
    );
  }

  return jsonResponse({ id: userId }, 201);
});
