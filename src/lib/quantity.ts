/**
 * Quantity parsing for stock counts / restock / spoilage inputs.
 * Quantities are whole, non-negative integers (units, bottles, pieces).
 */

/** Parse a whole, non-negative quantity from a text field. Returns null if invalid. */
export function parseQuantity(input: string): number | null {
  const cleaned = input.trim().replace(/,/g, '');
  if (cleaned === '') return null;
  if (!/^\d+$/.test(cleaned)) return null;
  const n = Number.parseInt(cleaned, 10);
  return Number.isSafeInteger(n) ? n : null;
}
