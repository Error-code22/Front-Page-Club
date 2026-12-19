/** ID helpers: UUIDs, device IDs and local receipt references. */

const DEVICE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Allowed format for a device id: e.g. `TAB-7K2F` or `BAR1`. */
export const DEVICE_ID_PATTERN = /^[A-Z0-9]{2,10}(-[A-Z0-9]{1,8})?$/;

export function uuid(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  // Fallback for older browsers: RFC4122 v4 from getRandomValues.
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function randomChars(count: number): string {
  let out = '';
  const bytes = new Uint8Array(count);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < count; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  for (let i = 0; i < count; i++) out += DEVICE_CHARS[bytes[i] % DEVICE_CHARS.length];
  return out;
}

/** Generate a device ID like `TAB-7K2F`. */
export function randomDeviceId(prefix = 'TAB'): string {
  return `${prefix}-${randomChars(4)}`;
}

/** Normalise user-entered device id: uppercase, strip invalid characters. */
export function sanitizeDeviceId(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 19);
}

export function isValidDeviceId(raw: string): boolean {
  return DEVICE_ID_PATTERN.test(raw);
}

/** Local receipt reference: `${deviceId}-${zero-padded counter}`, e.g. `TAB-7K2F-000123`. */
export function formatLocalRef(deviceId: string, counter: number, pad = 6): string {
  const safeCounter = Math.max(0, Math.floor(counter));
  return `${deviceId}-${String(safeCounter).padStart(pad, '0')}`;
}
