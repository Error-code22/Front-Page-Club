/** Key/value helpers for the Dexie `meta` table + well-known meta keys. */
import { db } from './dexie';
import { randomDeviceId } from '@/lib/ids';
import type { CachedProfile } from '@/types/domain';

export const META = {
  deviceId: 'device_id',
  saleCounter: 'sale_counter',
  cachedProfile: 'cached_profile',
  openShift: 'open_shift',
  lastSyncAt: 'last_sync_at',
  lastPullAt: 'last_pull_at',
  cursorProducts: 'cursor_products',
  cursorStockLevels: 'cursor_stock_levels',
  clockDrift: 'clock_drift_warning',
  closeShiftResultPrefix: 'close_shift_result:',
  lastAuthAt: 'last_auth_at',
  dashboardCachePrefix: 'dashboard_cache:',
  heldCarts: 'held_carts',
  favouriteProducts: 'favourite_products',
} as const;

export function heldCartsKey(): string {
  return META.heldCarts;
}

export function favouriteProductsKey(): string {
  return META.favouriteProducts;
}

export function closeShiftResultKey(shiftId: string): string {
  return `${META.closeShiftResultPrefix}${shiftId}`;
}

export function dashboardCacheKey(cacheKey: string): string {
  return `${META.dashboardCachePrefix}${cacheKey}`;
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key);
  if (!row) return fallback;
  return row.value as T;
}

export async function setMeta<T>(key: string, value: T): Promise<void> {
  await db.meta.put({ key, value });
}

export async function deleteMeta(key: string): Promise<void> {
  await db.meta.delete(key);
}

/** Returns this device's ID, generating and persisting `TAB-XXXX` on first use. */
export async function getDeviceId(): Promise<string> {
  const existing = await db.meta.get(META.deviceId);
  if (existing && typeof existing.value === 'string' && existing.value.length >= 2) {
    return existing.value;
  }
  const id = randomDeviceId();
  await db.meta.put({ key: META.deviceId, value: id });
  return id;
}

export async function getCachedProfile(): Promise<CachedProfile | null> {
  const row = await db.meta.get(META.cachedProfile);
  const value = row?.value;
  if (value && typeof value === 'object' && 'userId' in value && 'role' in value) {
    return value as CachedProfile;
  }
  return null;
}

export async function setCachedProfile(profile: CachedProfile | null): Promise<void> {
  if (profile === null) {
    await db.meta.delete(META.cachedProfile);
    return;
  }
  await db.meta.put({ key: META.cachedProfile, value: profile });
}
