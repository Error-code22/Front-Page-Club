/**
 * Time helpers. The club runs on Africa/Nairobi (UTC+3, no daylight saving),
 * so "Nairobi day" boundaries are computed with a fixed +03:00 offset.
 */
export const TIMEZONE = 'Africa/Nairobi';
export const NAIROBI_OFFSET = '+03:00';
const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000;

export function nowIso(): string {
  return new Date().toISOString();
}

/** Nairobi calendar date (YYYY-MM-DD) for a given instant. */
export function toNairobiDateString(input: Date | string | number = new Date()): string {
  const date = input instanceof Date ? input : new Date(input);
  const shifted = new Date(date.getTime() + NAIROBI_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Today's Nairobi date string (YYYY-MM-DD). */
export function todayNairobi(now: Date | number = new Date()): string {
  return toNairobiDateString(now);
}

/** Add (or subtract) days from a YYYY-MM-DD Nairobi date string. */
export function addDaysNairobi(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  const base = Date.UTC(y, m - 1, d) + days * 24 * 60 * 60 * 1000;
  const dt = new Date(base);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate(),
  ).padStart(2, '0')}`;
}

/**
 * UTC ISO instants bounding a Nairobi calendar day: [fromIso, toIso).
 * `fromIso` = 00:00 Nairobi, `toIso` = next day 00:00 Nairobi.
 */
export function nairobiDayRange(dateStr: string): { fromIso: string; toIso: string } {
  const from = new Date(`${dateStr}T00:00:00${NAIROBI_OFFSET}`);
  const to = new Date(from.getTime() + 24 * 60 * 60 * 1000);
  return { fromIso: from.toISOString(), toIso: to.toISOString() };
}

/** UTC ISO range for an inclusive list of Nairobi dates [startDate, endDate]. */
export function nairobiRange(
  startDate: string,
  endDate: string,
): { fromIso: string; toIso: string } {
  return {
    fromIso: nairobiDayRange(startDate).fromIso,
    toIso: nairobiDayRange(endDate).toIso,
  };
}

const timeFmt = new Intl.DateTimeFormat('en-KE', {
  timeZone: TIMEZONE,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
const dateFmt = new Intl.DateTimeFormat('en-KE', {
  timeZone: TIMEZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const shortDateFmt = new Intl.DateTimeFormat('en-KE', {
  timeZone: TIMEZONE,
  day: 'numeric',
  month: 'short',
});
const weekdayFmt = new Intl.DateTimeFormat('en-KE', {
  timeZone: TIMEZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

function safeDate(iso: string | number | Date | null | undefined): Date | null {
  if (iso === null || iso === undefined || iso === '') return null;
  const d = iso instanceof Date ? iso : new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** e.g. "8:15 PM" in Nairobi. */
export function formatTimeNairobi(iso: string | Date | null | undefined): string {
  const d = safeDate(iso);
  return d ? timeFmt.format(d) : '—';
}

/** e.g. "18 Dec 2026" in Nairobi. */
export function formatDateNairobi(iso: string | Date | null | undefined): string {
  const d = safeDate(iso);
  return d ? dateFmt.format(d) : '—';
}

/** e.g. "18 Dec" in Nairobi. */
export function formatShortDateNairobi(iso: string | Date | null | undefined): string {
  const d = safeDate(iso);
  return d ? shortDateFmt.format(d) : '—';
}

/** e.g. "Fri, 18 Dec" in Nairobi. */
export function formatWeekdayNairobi(iso: string | Date | null | undefined): string {
  const d = safeDate(iso);
  return d ? weekdayFmt.format(d) : '—';
}

/** e.g. "18 Dec 2026, 8:15 PM" in Nairobi. */
export function formatDateTimeNairobi(iso: string | Date | null | undefined): string {
  const d = safeDate(iso);
  return d ? `${dateFmt.format(d)}, ${timeFmt.format(d)}` : '—';
}

/** Human relative time: "just now", "2 min ago", "3 h ago", "2 d ago". */
export function timeAgo(iso: string | null | undefined, now: number = Date.now()): string {
  const d = safeDate(iso);
  if (!d) return 'never';
  const diffMs = now - d.getTime();
  if (diffMs < 0) {
    const aheadMin = Math.round(-diffMs / 60000);
    return aheadMin < 1 ? 'just now' : `in ${aheadMin} min`;
  }
  const sec = Math.floor(diffMs / 1000);
  if (sec < 45) return 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${Math.max(1, min)} min ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const days = Math.floor(hrs / 24);
  return `${days} d ago`;
}

/** Signed minutes between two instants: (b − a) in minutes (rounded). */
export function minutesBetween(aIso: string, bIso: string | number = Date.now()): number {
  const a = safeDate(aIso);
  const b = safeDate(bIso);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 60000);
}

/**
 * Warning when the device clock is more than 5 minutes away from server time.
 * `soldAtIso` is the device timestamp; `now` is the server time at sync.
 * Positive => device is behind; negative => device is ahead.
 */
export function clockDriftWarning(soldAtIso: string, now: number = Date.now()): string | null {
  const soldAt = safeDate(soldAtIso);
  if (!soldAt) return null;
  const driftMin = Math.round((now - soldAt.getTime()) / 60000);
  if (Math.abs(driftMin) <= 5) return null;
  if (driftMin < 0) {
    return `This device's clock is about ${Math.abs(driftMin)} min ahead. The server used its own time — please fix the device date & time.`;
  }
  return `This device's clock is about ${driftMin} min behind. The sale keeps its device time — please fix the device date & time.`;
}

/** Short date for a YYYY-MM-DD day string: "18 Dec". */
export function formatDayLabel(day: string): string {
  const d = safeDate(`${day}T12:00:00${NAIROBI_OFFSET}`);
  return d ? shortDateFmt.format(d) : day;
}

/** Convert a local datetime-local input value to an ISO instant (interpreted in Nairobi time). */
export function nairobiLocalInputToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const d = new Date(`${value}:00${NAIROBI_OFFSET}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
