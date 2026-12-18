// Kenyan phone number normalisation for SMS notifications.
// Pure helper — no Deno APIs — so it is easy to reason about and test.

const KENYAN_MOBILE_PATTERN = /^\+254\d{9}$/;

/**
 * Normalise a Kenyan mobile number to `+2547XXXXXXXX` / `+2541XXXXXXXX`.
 * Accepts 07XXXXXXXX, 01XXXXXXXX, 7XXXXXXXX, 1XXXXXXXX, 254XXXXXXXXX,
 * +254XXXXXXXXX and 00254XXXXXXXXX (spaces, dashes, dots and brackets ignored).
 * Returns null when the input is not a usable Kenyan mobile number.
 */
export function normaliseKenyanPhone(raw: string): string | null {
  if (typeof raw !== 'string') return null;

  let value = raw.replace(/[\s\-().]/g, '');
  if (!value) return null;

  if (value.startsWith('00')) value = `+${value.slice(2)}`;

  const digits = value.startsWith('+') ? value.slice(1) : value;
  if (!/^\d+$/.test(digits)) return null;

  let normalised: string | null = null;

  // 07XXXXXXXX / 01XXXXXXXX -> +2547XXXXXXXX / +2541XXXXXXXX
  if (digits.length === 10 && (digits.startsWith('07') || digits.startsWith('01'))) {
    normalised = `+254${digits.slice(1)}`;
  } else if (digits.length === 12 && digits.startsWith('254')) {
    // 254XXXXXXXXX -> +254XXXXXXXXX
    normalised = `+${digits}`;
  } else if (digits.length === 9 && (digits.startsWith('7') || digits.startsWith('1'))) {
    // 7XXXXXXXX / 1XXXXXXXX (no country code, no trunk zero)
    normalised = `+254${digits}`;
  }

  return normalised !== null && KENYAN_MOBILE_PATTERN.test(normalised) ? normalised : null;
}
