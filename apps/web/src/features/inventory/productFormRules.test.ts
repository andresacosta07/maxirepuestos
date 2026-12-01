import { describe, expect, it } from 'vitest';
import { pesosText, productFieldProblems, wholeText } from './productFormRules';

const ok = { brandId: 'b', ref: '72311', application: 'JETTA', costGross: '300000', stockMin: '1', targetStock: '2', useGlobal: true, margin: '' };

describe('reglas comunes del formulario de producto', () => {
  it('un producto completo no tiene problemas', () => {
    expect(productFieldProblems(ok)).toEqual([]);
  });

  it('lista lo que falta, en palabras', () => {
    expect(productFieldProblems({ ...ok, brandId: '', ref: ' ', application: '', costGross: '' })).toEqual([
      'la marca',
      'la referencia',
      'la aplicación',
      'el precio bruto (solo números, sin puntos)',
    ]);
  });

  it('el precio va solo con dígitos; el objetivo no puede ser menor que el mínimo', () => {
    expect(productFieldProblems({ ...ok, costGross: '300.000' })).toEqual(['el precio bruto (solo números, sin puntos)']);
    expect(productFieldProblems({ ...ok, stockMin: '3', targetStock: '2' })).toEqual(['el stock (el objetivo no puede ser menor que el mínimo)']);
  });

  it('la utilidad propia solo se revisa con «Usar configuración global» apagado', () => {
    expect(productFieldProblems({ ...ok, useGlobal: false, margin: '' })).toEqual(['la utilidad propia']);
    expect(productFieldProblems({ ...ok, useGlobal: false, margin: '45' })).toEqual([]);
    expect(productFieldProblems({ ...ok, useGlobal: false, margin: '2000' })).toEqual(['la utilidad propia']);
  });

  it('lee los números escritos', () => {
    expect([pesosText(''), pesosText(' 1200 '), pesosText('1.200')]).toEqual([undefined, 1200, NaN]);
    expect([wholeText('3'), wholeText(''), wholeText('-1')]).toEqual([3, NaN, NaN]);
  });
});
