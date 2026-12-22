import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { dismissBootSplash } from '@/lib/bootSplash';
import { useSettings } from '@/db/hooks';
import type { AuthContextValue, CachedProfile } from '@/types/domain';
import { AuthContext } from './context';
import {
  authenticateWithPassword,
  clearCachedProfile,
  DEACTIVATED_NOTICE,
  performLocalSignOut,
  resolveInitialSession,
  resolveProfileRefresh,
  safeStartSync,
  safeStopSync,
  verifyPasswordForUnlock,
} from './session';

type AuthStatus = AuthContextValue['status'];

/**
 * Owns the Supabase session + cached profile. Offline, a stored session plus
 * cached profile lets staff keep working; once online the profile is refreshed
 * (role changes apply immediately, deactivation signs the user out).
 */
export function AuthProvider({ children }: { children: ReactNode }): ReactElement {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [profile, setProfile] = useState<CachedProfile | null>(null);
  const [locked, setLocked] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const statusRef = useRef<AuthStatus>('loading');
  const signingInRef = useRef(false);
  const { autoLockMinutes } = useSettings();

  const updateStatus = useCallback((next: AuthStatus): void => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  // Hand control from the static index.html splash to the app once auth is
  // resolved (signed in, signed out or deactivated).
  useEffect(() => {
    if (status !== 'loading') dismissBootSplash();
  }, [status]);

  const applySignedOut = useCallback(
    (noticeMessage: string | null): void => {
      setProfile(null);
      updateStatus('signed_out');
      setLocked(false);
      if (noticeMessage !== null) setNotice(noticeMessage);
    },
    [updateStatus],
  );

  const forceSignOut = useCallback(
    async (noticeMessage: string | null): Promise<void> => {
      await performLocalSignOut();
      if (!mountedRef.current) return;
      applySignedOut(noticeMessage);
    },
    [applySignedOut],
  );

  // ---- Initial session restore (runs once) --------------------------------
  useEffect(() => {
    mountedRef.current = true;
    let disposed = false;

    const restore = async (): Promise<void> => {
      const outcome = await resolveInitialSession();
      if (disposed || !mountedRef.current) return;
      if (outcome.kind === 'signed_in') {
        setProfile(outcome.profile);
        updateStatus('signed_in');
        safeStartSync();
      } else if (outcome.kind === 'deactivated') {
        applySignedOut(DEACTIVATED_NOTICE);
      } else {
        applySignedOut(null);
      }
    };

    void restore();

    return () => {
      disposed = true;
      mountedRef.current = false;
    };
  }, [applySignedOut, updateStatus]);

  // ---- Profile refresh (online, auth events, role/deactivation changes) ---
  const refreshProfile = useCallback(async (): Promise<void> => {
    const outcome = await resolveProfileRefresh(statusRef.current === 'signed_in');
    if (!mountedRef.current) return;
    if (outcome.kind === 'signed_in') {
      setProfile(outcome.profile);
      updateStatus('signed_in');
    } else if (outcome.kind === 'signed_out') {
      applySignedOut(null);
    } else if (outcome.kind === 'deactivated') {
      applySignedOut(DEACTIVATED_NOTICE);
    }
  }, [applySignedOut, updateStatus]);

  // ---- Supabase auth state changes ----------------------------------------
  useEffect(() => {
    const { data: subscription } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'INITIAL_SESSION') return;

      if (event === 'SIGNED_OUT') {
        window.setTimeout(() => {
          if (!mountedRef.current) return;
          safeStopSync();
          void clearCachedProfile();
          applySignedOut(null);
        }, 0);
        return;
      }

      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        // Our own signIn() already fetched the profile; skip its echo.
        if (event === 'SIGNED_IN' && signingInRef.current) return;
        // Defer Supabase calls out of the callback (supabase-js deadlock warning).
        window.setTimeout(() => {
          void refreshProfile();
        }, 0);
      }
    });

    return () => {
      subscription.subscription.unsubscribe();
    };
  }, [applySignedOut, refreshProfile]);

  // ---- Back online → refresh profile --------------------------------------
  useEffect(() => {
    const handleOnline = (): void => {
      void refreshProfile();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [refreshProfile]);

  // ---- signIn / signOut / unlock ------------------------------------------
  const signIn = useCallback(
    async (emailInput: string, password: string): Promise<{ error: string | null }> => {
      const email = emailInput.trim();
      if (!email || !password) return { error: 'Enter your email and password.' };
      if (!navigator.onLine) {
        return { error: "You're offline. Connect to the internet to log in." };
      }

      signingInRef.current = true;
      try {
        const outcome = await authenticateWithPassword(email, password);
        if (outcome.kind === 'error') return { error: outcome.error };
        if (!mountedRef.current) {
          return { error: outcome.kind === 'deactivated' ? DEACTIVATED_NOTICE : null };
        }
        if (outcome.kind === 'deactivated') {
          applySignedOut(DEACTIVATED_NOTICE);
          return { error: DEACTIVATED_NOTICE };
        }
        setProfile(outcome.profile);
        updateStatus('signed_in');
        setNotice(null);
        setLocked(false);
        safeStartSync();
        return { error: null };
      } finally {
        signingInRef.current = false;
      }
    },
    [applySignedOut, updateStatus],
  );

  const signOut = useCallback(async (): Promise<void> => {
    await forceSignOut(null);
    if (mountedRef.current) setNotice(null);
  }, [forceSignOut]);

  const unlock = useCallback(
    async (password: string): Promise<{ ok: boolean; error?: string }> => {
      if (!navigator.onLine) return { ok: false, error: 'Connect to the internet to unlock.' };
      const email = profile?.email ?? null;
      if (!email) return { ok: false, error: 'Log in again.' };
      if (!password) return { ok: false, error: 'Enter your password.' };
      const result = await verifyPasswordForUnlock(email, password);
      if (result.ok && mountedRef.current) setLocked(false);
      return result;
    },
    [profile],
  );

  const clearNotice = useCallback((): void => {
    setNotice(null);
  }, []);

  // ---- Inactivity lock ----------------------------------------------------
  useEffect(() => {
    if (status !== 'signed_in' || autoLockMinutes <= 0) {
      setLocked(false);
      return;
    }
    if (locked) return;

    let timer: number | undefined;
    const resetTimer = (): void => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setLocked(true);
      }, autoLockMinutes * 60_000);
    };
    const activityEvents = ['pointerdown', 'keydown', 'touchstart'] as const;
    activityEvents.forEach((name) => window.addEventListener(name, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      activityEvents.forEach((name) => window.removeEventListener(name, resetTimer));
    };
    // `locked` is a dependency so locking/unlocking starts/stops the timer.
  }, [status, autoLockMinutes, locked]);

  // ---- Context value ------------------------------------------------------
  const role = profile?.role ?? null;
  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      profile,
      role,
      isManager: role === 'owner' || role === 'manager',
      isOwner: role === 'owner',
      locked,
      notice,
      clearNotice,
      signIn,
      signOut,
      refreshProfile,
      unlock,
    }),
    [status, profile, role, locked, notice, clearNotice, signIn, signOut, refreshProfile, unlock],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
