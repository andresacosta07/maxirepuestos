import { describe, expect, it } from 'vitest';
import { pageRange } from './pagination';

describe('paginación', () => {
  it('primera, del medio y última página', () => {
    expect(pageRange(1, 25, 1593)).toEqual({ first: 1, last: 25, pages: 64 });
    expect(pageRange(2, 25, 1593)).toEqual({ first: 26, last: 50, pages: 64 });
    expect(pageRange(64, 25, 1593)).toEqual({ first: 1576, last: 1593, pages: 64 });
  });

  it('sin resultados hay una sola página y no se muestra rango', () => {
    expect(pageRange(1, 25, 0)).toEqual({ first: 0, last: 0, pages: 1 });
  });
});
