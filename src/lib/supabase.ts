import { createClient } from '@supabase/supabase-js';
import { env } from './env';

/**
 * Single Supabase browser client (anon key only — NEVER the service-role key).
 * Sessions persist in localStorage so the app can open offline.
 * Rows/results are validated with zod at the edges where it matters.
 */
export const supabase = createClient(env.supabaseUrl, env.supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'fpc-pos-auth',
  },
  global: {
    headers: { 'x-application-name': 'front-page-club-pos' },
  },
  realtime: {
    params: { eventsPerSecond: 5 },
  },
});

export const AUTH_STORAGE_KEY = 'fpc-pos-auth';
