import { describe, expect, it } from 'vitest';
import { monthLabel, shiftMonth } from './MonthPicker';

describe('MonthPicker', () => {
  it('moves across years in both directions', () => {
    expect(shiftMonth('2026-11', 1)).toBe('2026-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-11', -13)).toBe('2025-10');
  });

  it('names the month in Spanish', () => {
    expect(monthLabel('2026-11')).toBe('Noviembre 2026');
  });
});
