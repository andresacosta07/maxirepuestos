import { describe, expect, it } from 'vitest';
import { productDetail, productName } from './product-name';

describe('nombre con que se muestra un repuesto', () => {
  it('va la categoría y la aplicación', () => {
    expect(productName({ category: 'PASTILLAS DE FRENO', application: 'VOLKSWAGEN GOLF (06/10)' })).toBe('PASTILLAS DE FRENO · VOLKSWAGEN GOLF (06/10)');
  });

  it('limpia espacios repetidos y la coma que sobra al final', () => {
    expect(productName({ category: 'AMORTIGUADORES', application: '  VOLKSWAGEN JETTA (05/17),   PASSAT (06/17), ' })).toBe(
      'AMORTIGUADORES · VOLKSWAGEN JETTA (05/17), PASSAT (06/17)',
    );
  });

  it('sin aplicación queda solo la categoría', () => {
    expect(productName({ category: 'GRASA', application: '  ' })).toBe('GRASA');
  });
});

describe('detalle pequeño de un repuesto', () => {
  it('marca y referencia con la posición y el lado', () => {
    expect(productDetail({ brand: 'TECHNOGAMA', ref: '95026519', position: 'TRASERA', side: 'IZQ/DER' })).toBe('TECHNOGAMA 95026519 · TRASERA IZQ/DER');
  });

  it('solo lo que tiene: sin posición, o sin nada de ubicación', () => {
    expect(productDetail({ brand: 'MONROE', ref: '72311', position: null, side: 'IZQ' })).toBe('MONROE 72311 · IZQ');
    expect(productDetail({ brand: 'PSC', ref: 'SINREF_TOP-2' })).toBe('PSC SINREF_TOP-2');
  });
});
