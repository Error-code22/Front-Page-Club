import { describe, expect, it } from 'vitest';
import { applyNumberPadKey } from './numberPadLogic';

describe('applyNumberPadKey', () => {
  it('appends digits', () => {
    expect(applyNumberPadKey('', '1')).toBe('1');
    expect(applyNumberPadKey('1', '2')).toBe('12');
    expect(applyNumberPadKey('12', '3')).toBe('123');
  });

  it('never produces a leading zero', () => {
    expect(applyNumberPadKey('', '0')).toBe('');
    expect(applyNumberPadKey('0', '5')).toBe('5');
    expect(applyNumberPadKey('1', '0')).toBe('10');
  });

  it('respects decimals', () => {
    expect(applyNumberPadKey('12', '.')).toBe('12.');
    expect(applyNumberPadKey('', '.')).toBe('0.');
    expect(applyNumberPadKey('0', '.')).toBe('0.');
    expect(applyNumberPadKey('12.', '.')).toBe('12.');
    expect(applyNumberPadKey('12.5', '.')).toBe('12.5');
  });

  it('respects maxLength', () => {
    expect(applyNumberPadKey('12345678901', '2', { maxLength: 12 })).toBe('123456789012');
    expect(applyNumberPadKey('123456789012', '3', { maxLength: 12 })).toBe('123456789012');
  });

  it('disables decimals when allowed false', () => {
    expect(applyNumberPadKey('12', '.', { allowDecimal: false })).toBe('12');
    expect(applyNumberPadKey('', '.', { allowDecimal: false })).toBe('');
  });

  it('clears and backspaces', () => {
    expect(applyNumberPadKey('123', 'C')).toBe('');
    expect(applyNumberPadKey('123', 'BACKSPACE')).toBe('12');
    expect(applyNumberPadKey('', 'BACKSPACE')).toBe('');
    expect(applyNumberPadKey('1', 'BACKSPACE')).toBe('');
  });

  it('ignores unknown keys', () => {
    expect(applyNumberPadKey('12', 'X')).toBe('12');
    expect(applyNumberPadKey('12', 'ENTER')).toBe('12');
  });
});
