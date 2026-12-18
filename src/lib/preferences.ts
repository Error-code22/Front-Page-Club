/** Per-device preferences stored in Dexie `meta` (paper width, sound, theme). */
import { db } from '@/db/dexie';
import type { DevicePreferences, PaperWidth } from '@/types/domain';

export const PREF_KEYS = {
  paperWidth: 'pref_paper_width',
  soundEnabled: 'pref_sound_enabled',
  theme: 'pref_theme',
} as const;

export const DEFAULT_DEVICE_PREFERENCES: DevicePreferences = {
  receiptPaperWidth: '58',
  soundEnabled: true,
  theme: 'dark',
};

function parsePrefs(rows: { key: string; value: unknown }[]): DevicePreferences {
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const width = map.get(PREF_KEYS.paperWidth);
  const sound = map.get(PREF_KEYS.soundEnabled);
  const theme = map.get(PREF_KEYS.theme);
  return {
    receiptPaperWidth: width === '80' ? '80' : '58',
    soundEnabled: typeof sound === 'boolean' ? sound : true,
    theme: theme === 'light' ? 'light' : 'dark',
  };
}

export async function getDevicePreferences(): Promise<DevicePreferences> {
  const keys = Object.values(PREF_KEYS);
  const rows = await db.meta.where('key').anyOf(keys).toArray();
  return parsePrefs(rows);
}

export async function setDevicePreference<K extends keyof DevicePreferences>(
  key: K,
  value: DevicePreferences[K],
): Promise<void> {
  const metaKey =
    key === 'receiptPaperWidth'
      ? PREF_KEYS.paperWidth
      : key === 'soundEnabled'
        ? PREF_KEYS.soundEnabled
        : PREF_KEYS.theme;
  await db.meta.put({ key: metaKey, value });
  if (key === 'theme') applyTheme(value as DevicePreferences['theme']);
}

export function parseDevicePreferences(rows: { key: string; value: unknown }[]): DevicePreferences {
  return parsePrefs(rows);
}

export function isValidPaperWidth(v: unknown): v is PaperWidth {
  return v === '58' || v === '80';
}

/** Toggle the `dark` class on <html>. Dark is the default theme. */
export function applyTheme(theme: 'dark' | 'light'): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b0f14' : '#f5f7fa');
}
