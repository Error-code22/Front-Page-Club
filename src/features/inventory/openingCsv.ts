/**
 * Opening-stock CSV parsing & validation (pure, testable).
 * Columns: name, category, price, cost, opening_qty, threshold, barcode, unit, sku
 * Only name, price and opening_qty are required.
 */
import { parseAmountToCents } from '@/lib/money';
import { parseQuantity } from '@/lib/quantity';

export type OpeningCsvRow = {
  name: string;
  category: string;
  price: string;
  cost: string;
  opening_qty: string;
  threshold: string;
  barcode: string;
  unit: string;
  sku: string;
};

export type ParsedOpeningRow = OpeningCsvRow & {
  errors: string[];
  priceCents: number | null;
  costCents: number | null;
  openingQty: number | null;
  thresholdQty: number | null;
  valid: boolean;
};

export const OPENING_CSV_COLUMNS = [
  'name',
  'category',
  'price',
  'cost',
  'opening_qty',
  'threshold',
  'barcode',
  'unit',
  'sku',
] as const;

export const OPENING_CSV_TEMPLATE = `name,category,price,cost,opening_qty,threshold,barcode,unit,sku
Tusker Lager 500ml,Beer,300,210,48,12,,piece,
Water 500ml,Soft drinks,50,25,60,12,,piece,
Crisps,Snacks,50,30,30,6,,piece,
`;

/** Split a CSV line, honouring simple double-quoted fields. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out.map((c) => c.trim());
}

function invalidHeaderRow(): ParsedOpeningRow {
  return {
    name: '',
    category: '',
    price: '',
    cost: '',
    opening_qty: '',
    threshold: '',
    barcode: '',
    unit: '',
    sku: '',
    errors: ['Invalid CSV header. Expected: ' + OPENING_CSV_COLUMNS.join(', ')],
    priceCents: null,
    costCents: null,
    openingQty: null,
    thresholdQty: null,
    valid: false,
  };
}

export function parseOpeningCsv(text: string): ParsedOpeningRow[] {
  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim() !== '');
  if (lines.length < 2) return [];
  const header = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  if (!OPENING_CSV_COLUMNS.every((c) => header.includes(c))) {
    return [invalidHeaderRow()];
  }
  const idx = (name: string) => header.indexOf(name);
  const rows: ParsedOpeningRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i]);
    const row: OpeningCsvRow = {
      name: cols[idx('name')] ?? '',
      category: cols[idx('category')] ?? '',
      price: cols[idx('price')] ?? '',
      cost: cols[idx('cost')] ?? '',
      opening_qty: cols[idx('opening_qty')] ?? '',
      threshold: cols[idx('threshold')] ?? '',
      barcode: cols[idx('barcode')] ?? '',
      unit: cols[idx('unit')] ?? '',
      sku: cols[idx('sku')] ?? '',
    };
    const errors: string[] = [];
    if (!row.name) errors.push('Name is required.');
    const priceCents = parseAmountToCents(row.price);
    if (priceCents === null || priceCents <= 0) errors.push('Price must be a positive number.');
    const costCents = row.cost ? parseAmountToCents(row.cost) : null;
    if (row.cost && (costCents === null || costCents < 0)) {
      errors.push('Cost must be a positive number or empty.');
    }
    const openingQty = parseQuantity(row.opening_qty);
    if (openingQty === null || openingQty < 0) errors.push('Opening qty must be a whole number.');
    const thresholdQty = row.threshold ? parseQuantity(row.threshold) : null;
    if (row.threshold && (thresholdQty === null || thresholdQty < 0)) {
      errors.push('Threshold must be a whole number or empty.');
    }
    rows.push({
      ...row,
      errors,
      priceCents,
      costCents,
      openingQty,
      thresholdQty,
      valid: errors.length === 0,
    });
  }
  return rows;
}
