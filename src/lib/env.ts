/**
 * Environment configuration. Safe to import anywhere: never throws when a
 * variable is missing — the app shows a setup warning instead.
 */
const rawUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const rawKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
const rawName = (import.meta.env.VITE_APP_NAME ?? '').trim();
const rawVapid = (import.meta.env.VITE_VAPID_PUBLIC_KEY ?? '').trim();

export const APP_NAME = rawName || 'Front Page Club';

export const env = {
  appName: APP_NAME,
  supabaseUrl: rawUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey: rawKey || 'placeholder-anon-key',
  vapidPublicKey: rawVapid,
  isSupabaseConfigured: rawUrl.length > 0 && rawKey.length > 0,
  hasVapidKey: rawVapid.length > 0,
  isDev: import.meta.env.DEV,
  mode: import.meta.env.MODE,
  appVersion: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0',
  buildTime: typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : '',
} as const;
