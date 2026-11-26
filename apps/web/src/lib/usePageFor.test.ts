import { describe, expect, it } from 'vitest';
import { pageFor } from './usePageFor';

describe('página de una lista con filtros (M-19)', () => {
  it('conserva la página mientras los filtros no cambian', () => {
    expect(pageFor({ key: '["monroe"]', page: 3 }, '["monroe"]')).toBe(3);
  });

  it('vuelve a la 1 en cuanto cambian los filtros (sin pedir antes la página vieja con los filtros nuevos)', () => {
    expect(pageFor({ key: '["monroe"]', page: 3 }, '["corven"]')).toBe(1);
  });
});
