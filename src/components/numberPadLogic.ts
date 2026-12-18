/** Pure logic for the big number pad used by the POS cart / payment sheet.
 * Value is a decimal digit string like "1250.5" or "". No currency symbol. */
export interface NumberPadOptions {
  allowDecimal?: boolean;
  maxLength?: number; // max characters in the value string (default 12)
}

export function applyNumberPadKey(
  value: string,
  key: string,
  opts: NumberPadOptions = {},
): string {
  const allowDecimal = opts.allowDecimal ?? true;
  const maxLength = opts.maxLength ?? 12;

  // Clamp length before any append operation.
  const clipped = value.slice(0, maxLength);
  if (clipped !== value) return clipped;

  if (key === 'C') return '';
  if (key === 'BACKSPACE') {
    if (value === '') return '';
    return value.slice(0, -1);
  }

  if (/^\d$/.test(key)) {
    // leading-zero rules: never "01", but "0" then digit → just the digit; "0." keeps zero.
    if (value === '' && key === '0') return '';
    if (value === '0') return key;
    if (value === '') return key;
    return (clipped + key).slice(0, maxLength);
  }

  if (key === '.') {
    if (!allowDecimal) return clipped;
    if (clipped === '') return '0.';
    if (clipped === '0') return '0.';
    if (clipped.includes('.')) return clipped;
    return (clipped + '.').slice(0, maxLength);
  }

  return clipped;
}

export function parseNumberPadValue(value: string): number | null {
  if (value === '' || value === '.') return null;
  return Number(value);
}
