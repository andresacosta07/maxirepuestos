import { describe, expect, it } from 'vitest';
import { normalizeKey } from './text';

describe('normalizeKey', () => {
  it('removes accents, case and extra spaces', () => {
    expect(normalizeKey('  Rótula   SUPERIOR ')).toBe('rotula superior');
  });

  it('treats Monroe and MONROE as the same key', () => {
    expect(normalizeKey('Monroe')).toBe(normalizeKey('MONROE'));
  });

  it('keeps the ñ base letter without accent marks', () => {
    expect(normalizeKey('MUÑECOS')).toBe('munecos');
  });
});
