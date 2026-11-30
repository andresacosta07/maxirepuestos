import { describe, expect, it } from 'vitest';
import { activeFilterCount } from './filters';

describe('filtros puestos', () => {
  it('cuenta los textos con algo escrito y las casillas marcadas', () => {
    expect(activeFilterCount(['', '  ', false])).toBe(0);
    expect(activeFilterCount(['monroe', 'cat-1', '', true, false])).toBe(3);
  });
});
