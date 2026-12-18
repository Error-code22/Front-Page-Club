import { describe, expect, it } from 'vitest';
import { varianceView } from './shiftHelpers';

describe('varianceView', () => {
  it('marks positive variance as over', () => {
    expect(varianceView(5000)).toEqual({ label: 'Over', color: 'green' });
  });
  it('marks negative variance as short', () => {
    expect(varianceView(-5000)).toEqual({ label: 'Short', color: 'red' });
  });
  it('marks zero as balanced', () => {
    expect(varianceView(0)).toEqual({ label: 'Balanced', color: 'gray' });
  });
});
