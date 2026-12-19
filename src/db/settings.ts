/** App settings: mapping between the DB `settings` key/value rows and `AppSettings`. */
import { db } from './dexie';
import { nowIso } from '@/lib/time';
import type { JsonValue, SettingRow } from '@/types/db';
import type { AppSettings } from '@/types/domain';

export const SETTING_KEYS = {
  clubName: 'club_name',
  currency: 'currency',
  timezone: 'timezone',
  receiptFooter: 'receipt_footer',
  defaultLowStockThreshold: 'default_low_stock_threshold',
  requireOpenShift: 'require_open_shift',
  autoLockMinutes: 'auto_lock_minutes',
} as const;

export type SettingKey = (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS];

export const DEFAULT_SETTINGS: AppSettings = {
  clubName: 'Front Page Club',
  currency: 'KES',
  timezone: 'Africa/Nairobi',
  receiptFooter: 'Thank you, come again!',
  defaultLowStockThreshold: 5,
  requireOpenShift: false,
  autoLockMinutes: 0,
};

function asString(v: JsonValue | undefined, fallback: string): string {
  return typeof v === 'string' && v.trim() !== '' ? v : fallback;
}

function asNumber(v: JsonValue | undefined, fallback: number): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return fallback;
}

function asBoolean(v: JsonValue | undefined, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/** Convert rows from the `settings` table into the app-level settings object. */
export function settingsRowsToAppSettings(rows: readonly SettingRow[]): AppSettings {
  const map = new Map<string, JsonValue>();
  for (const row of rows) map.set(row.key, row.value);
  return {
    clubName: asString(map.get(SETTING_KEYS.clubName), DEFAULT_SETTINGS.clubName),
    currency: asString(map.get(SETTING_KEYS.currency), DEFAULT_SETTINGS.currency),
    timezone: asString(map.get(SETTING_KEYS.timezone), DEFAULT_SETTINGS.timezone),
    receiptFooter: asString(map.get(SETTING_KEYS.receiptFooter), DEFAULT_SETTINGS.receiptFooter),
    defaultLowStockThreshold: Math.max(
      0,
      Math.round(
        asNumber(
          map.get(SETTING_KEYS.defaultLowStockThreshold),
          DEFAULT_SETTINGS.defaultLowStockThreshold,
        ),
      ),
    ),
    requireOpenShift: asBoolean(
      map.get(SETTING_KEYS.requireOpenShift),
      DEFAULT_SETTINGS.requireOpenShift,
    ),
    autoLockMinutes: Math.max(
      0,
      Math.round(asNumber(map.get(SETTING_KEYS.autoLockMinutes), DEFAULT_SETTINGS.autoLockMinutes)),
    ),
  };
}

/** Convert an app-level settings patch into DB key/value rows. */
export function appSettingsToRows(
  patch: Partial<AppSettings>,
): { key: SettingKey; value: JsonValue }[] {
  const rows: { key: SettingKey; value: JsonValue }[] = [];
  if (patch.clubName !== undefined)
    rows.push({ key: SETTING_KEYS.clubName, value: patch.clubName });
  if (patch.currency !== undefined)
    rows.push({ key: SETTING_KEYS.currency, value: patch.currency });
  if (patch.timezone !== undefined)
    rows.push({ key: SETTING_KEYS.timezone, value: patch.timezone });
  if (patch.receiptFooter !== undefined) {
    rows.push({ key: SETTING_KEYS.receiptFooter, value: patch.receiptFooter });
  }
  if (patch.defaultLowStockThreshold !== undefined) {
    rows.push({
      key: SETTING_KEYS.defaultLowStockThreshold,
      value: patch.defaultLowStockThreshold,
    });
  }
  if (patch.requireOpenShift !== undefined) {
    rows.push({ key: SETTING_KEYS.requireOpenShift, value: patch.requireOpenShift });
  }
  if (patch.autoLockMinutes !== undefined) {
    rows.push({ key: SETTING_KEYS.autoLockMinutes, value: patch.autoLockMinutes });
  }
  return rows;
}

/** Write one setting locally (Dexie). Used by the sync pull and the settings screen. */
export async function writeSettingLocal(key: SettingKey, value: JsonValue): Promise<void> {
  await db.settings.put({ key, value, updated_at: nowIso() });
}
