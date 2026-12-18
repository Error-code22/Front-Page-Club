/**
 * Session/profile helpers for AuthProvider. Keeps Supabase + Dexie side effects
 * out of the React component so the provider stays small and readable.
 */
import { supabase } from '@/lib/supabase';
import { friendlyError, isNetworkError, withTimeout } from '@/lib/errors';
import { nowIso } from '@/lib/time';
import { getCachedProfile, META, setCachedProfile, setMeta } from '@/db/meta';
import { startSync, stopSync } from '@/sync';
import type { CachedProfile } from '@/types/domain';
import { fetchProfile } from './profile';

export const AUTH_TIMEOUT_MS = 15_000;
export const DEACTIVATED_NOTICE =
  'Your account has been deactivated. Please contact the owner.';
const SESSION_EXPIRED_MESSAGE = 'Could not start your session. Please try again.';

export async function persistProfile(profile: CachedProfile): Promise<void> {
  try {
    await setCachedProfile(profile);
    await setMeta(META.lastAuthAt, nowIso());
  } catch {
    /* Cache writes are best effort — the live session still works. */
  }
}

export async function clearCachedProfile(): Promise<void> {
  try {
    await setCachedProfile(null);
  } catch {
    /* ignore */
  }
}

export function safeStartSync(): void {
  try {
    startSync();
  } catch {
    /* The sync engine must never break auth. */
  }
}

export function safeStopSync(): void {
  try {
    stopSync();
  } catch {
    /* ignore */
  }
}

/** stopSync + clear cached profile + best-effort Supabase sign-out. */
export async function performLocalSignOut(): Promise<void> {
  safeStopSync();
  await clearCachedProfile();
  try {
    await supabase.auth.signOut();
  } catch {
    /* Local sign-out still proceeds. */
  }
}

export type SessionOutcome =
  | { kind: 'signed_in'; profile: CachedProfile }
  | { kind: 'signed_out' }
  | { kind: 'deactivated' };

/**
 * Initial restore: Supabase session → fresh profile (online) or cached profile
 * (offline/failed fetch). A deactivated profile signs out immediately.
 */
export async function resolveInitialSession(): Promise<SessionOutcome> {
  let userId: string | null = null;
  try {
    const { data } = await withTimeout(supabase.auth.getSession(), AUTH_TIMEOUT_MS);
    userId = data.session?.user.id ?? null;
  } catch {
    userId = null;
  }
  if (!userId) {
    await clearCachedProfile();
    return { kind: 'signed_out' };
  }

  let cached: CachedProfile | null = null;
  try {
    cached = await getCachedProfile();
  } catch {
    cached = null;
  }
  const usableCache = cached && cached.userId === userId ? cached : null;

  const fromCacheOrOut = async (): Promise<SessionOutcome> => {
    if (usableCache) {
      if (!usableCache.isActive) {
        await performLocalSignOut();
        return { kind: 'deactivated' };
      }
      return { kind: 'signed_in', profile: usableCache };
    }
    await clearCachedProfile();
    return { kind: 'signed_out' };
  };

  if (navigator.onLine) {
    try {
      const fresh = await fetchProfile(userId);
      if (!fresh.isActive) {
        await performLocalSignOut();
        return { kind: 'deactivated' };
      }
      await persistProfile(fresh);
      return { kind: 'signed_in', profile: fresh };
    } catch {
      return fromCacheOrOut();
    }
  }

  return fromCacheOrOut();
}

export type RefreshOutcome =
  | { kind: 'noop' }
  | { kind: 'signed_in'; profile: CachedProfile }
  | { kind: 'signed_out' }
  | { kind: 'deactivated' };

/**
 * Online profile refresh (window online / auth events): applies role changes
 * and deactivation immediately; keeps the current state on network errors.
 */
export async function resolveProfileRefresh(
  currentlySignedIn: boolean,
): Promise<RefreshOutcome> {
  if (!navigator.onLine) return { kind: 'noop' };

  let userId: string | null = null;
  try {
    const { data } = await withTimeout(supabase.auth.getSession(), AUTH_TIMEOUT_MS);
    userId = data.session?.user.id ?? null;
  } catch {
    return { kind: 'noop' };
  }

  if (!userId) {
    if (!currentlySignedIn) return { kind: 'noop' };
    safeStopSync();
    await clearCachedProfile();
    return { kind: 'signed_out' };
  }

  try {
    const fresh = await fetchProfile(userId);
    if (!fresh.isActive) {
      await performLocalSignOut();
      return { kind: 'deactivated' };
    }
    await persistProfile(fresh);
    return { kind: 'signed_in', profile: fresh };
  } catch {
    return { kind: 'noop' };
  }
}

export type AuthenticateOutcome =
  | { kind: 'error'; error: string }
  | { kind: 'signed_in'; profile: CachedProfile }
  | { kind: 'deactivated' };

/** Email/password sign-in + profile fetch (caller checks online/empty fields). */
export async function authenticateWithPassword(
  email: string,
  password: string,
): Promise<AuthenticateOutcome> {
  let authError: unknown = null;
  try {
    const response = await withTimeout(
      supabase.auth.signInWithPassword({ email, password }),
      AUTH_TIMEOUT_MS,
    );
    authError = response.error;
  } catch (thrown) {
    return { kind: 'error', error: friendlyError(thrown, null) };
  }
  if (authError) return { kind: 'error', error: friendlyError(authError, null) };

  let userId: string | null = null;
  try {
    const { data } = await supabase.auth.getSession();
    userId = data.session?.user.id ?? null;
  } catch {
    userId = null;
  }
  if (!userId) {
    await performLocalSignOut();
    return { kind: 'error', error: SESSION_EXPIRED_MESSAGE };
  }

  try {
    const fresh = await fetchProfile(userId);
    if (!fresh.isActive) {
      await performLocalSignOut();
      return { kind: 'deactivated' };
    }
    await persistProfile(fresh);
    return { kind: 'signed_in', profile: fresh };
  } catch (thrown) {
    await performLocalSignOut();
    return { kind: 'error', error: friendlyError(thrown, null) };
  }
}

/** Re-verify the user's password for unlocking the screen (online only). */
export async function verifyPasswordForUnlock(
  email: string,
  password: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { error } = await withTimeout(
      supabase.auth.signInWithPassword({ email, password }),
      AUTH_TIMEOUT_MS,
    );
    if (error) return { ok: false, error: 'Wrong password.' };
    return { ok: true };
  } catch (thrown) {
    if (isNetworkError(thrown)) return { ok: false, error: friendlyError(thrown, null) };
    return { ok: false, error: 'Wrong password.' };
  }
}
