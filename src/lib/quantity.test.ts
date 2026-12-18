import { describe, expect, it } from 'vitest';
import { parseQuantity } from './quantity';

describe('parseQuantity', () => {
  it('parses whole non-negative integers', () => {
    expect(parseQuantity('0')).toBe(0);
    expect(parseQuantity('48')).toBe(48);
    expect(parseQuantity(' 1,200 ')).toBe(1200);
  });

  it('rejects empty, decimals, negatives and junk', () => {
    expect(parseQuantity('')).toBeNull();
    expect(parseQuantity('   ')).toBeNull();
    expect(parseQuantity('1.5')).toBeNull();
    expect(parseQuantity('-3')).toBeNull();
    expect(parseQuantity('12pcs')).toBeNull();
    expect(parseQuantity('abc')).toBeNull();
  });
});
