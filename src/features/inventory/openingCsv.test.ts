import { describe, expect, it } from 'vitest';
import {
  OPENING_CSV_TEMPLATE,
  parseOpeningCsv,
  splitCsvLine,
} from './openingCsv';

describe('splitCsvLine', () => {
  it('splits plain and quoted fields', () => {
    expect(splitCsvLine('a, b ,c')).toEqual(['a', 'b', 'c']);
    expect(splitCsvLine('"Tusker, 500ml",Beer,300')).toEqual(['Tusker, 500ml', 'Beer', '300']);
    expect(splitCsvLine('"He said ""hi""",x')).toEqual(['He said "hi"', 'x']);
  });
});

describe('parseOpeningCsv', () => {
  it('parses the bundled template into three valid rows', () => {
    const rows = parseOpeningCsv(OPENING_CSV_TEMPLATE);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.valid)).toBe(true);
    expect(rows[0]).toMatchObject({
      name: 'Tusker Lager 500ml',
      category: 'Beer',
      priceCents: 30000,
      costCents: 21000,
      openingQty: 48,
      thresholdQty: 12,
      unit: 'piece',
    });
    expect(rows[1].priceCents).toBe(5000);
  });

  it('accepts CRLF line endings, quoted commas and any column order', () => {
    const csv = [
      'opening_qty,price,name,SKU,unit,threshold,cost,barcode,category',
      '10,120.50,"Soda, 500ml",SOD-1,bottle,3,80,,Drinks',
    ].join('\r\n');
    const rows = parseOpeningCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0].valid).toBe(true);
    expect(rows[0].name).toBe('Soda, 500ml');
    expect(rows[0].priceCents).toBe(12050);
    expect(rows[0].costCents).toBe(8000);
    expect(rows[0].openingQty).toBe(10);
    expect(rows[0].thresholdQty).toBe(3);
    expect(rows[0].sku).toBe('SOD-1');
  });

  it('flags a bad header once', () => {
    const rows = parseOpeningCsv('name,price\nBeer,100');
    expect(rows).toHaveLength(1);
    expect(rows[0].valid).toBe(false);
    expect(rows[0].errors[0]).toMatch(/Invalid CSV header/);
  });

  it('returns no rows for a header-only or empty input', () => {
    expect(parseOpeningCsv('')).toEqual([]);
    expect(parseOpeningCsv(OPENING_CSV_TEMPLATE.split('\n')[0])).toEqual([]);
  });

  it('validates each row and collects errors', () => {
    const csv = [
      'name,category,price,cost,opening_qty,threshold,barcode,unit,sku',
      ',Beer,300,210,48,12,,piece,',
      'Bad Price,Beer,-5,abc,1.5,-2,,piece,',
      'No Cost,Snacks,50,,0,,,piece,',
    ].join('\n');
    const rows = parseOpeningCsv(csv);
    expect(rows).toHaveLength(3);

    expect(rows[0].valid).toBe(false);
    expect(rows[0].errors).toContain('Name is required.');

    expect(rows[1].valid).toBe(false);
    expect(rows[1].errors).toEqual(
      expect.arrayContaining([
        'Price must be a positive number.',
        'Cost must be a positive number or empty.',
        'Opening qty must be a whole number.',
        'Threshold must be a whole number or empty.',
      ]),
    );

    // Cost and threshold are optional; zero opening qty is allowed.
    expect(rows[2].valid).toBe(true);
    expect(rows[2].costCents).toBeNull();
    expect(rows[2].thresholdQty).toBeNull();
    expect(rows[2].openingQty).toBe(0);
  });

  it('ignores blank lines', () => {
    const csv = '\n' + OPENING_CSV_TEMPLATE + '\n\n';
    expect(parseOpeningCsv(csv)).toHaveLength(3);
  });
});
