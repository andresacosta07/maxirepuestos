import { describe, expect, it } from 'vitest';
import { formatCop } from './format';

describe('formatCop', () => {
  it('formats pesos without decimals', () => {
    expect(formatCop(518000).replace(/\s/g, ' ')).toMatch(/518\.000/);
  });
});
