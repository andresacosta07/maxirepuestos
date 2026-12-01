import { describe, expect, it } from 'vitest';
import { quantityDigits, quantityValue } from './quantityText';

describe('cantidad que se escribe en la venta', () => {
  it('se puede borrar: vacío todavía no es una cantidad', () => {
    expect(quantityDigits('')).toBe('');
    expect(quantityValue('', 5)).toBeNull();
  });

  it('solo cuentan los dígitos, sin ceros a la izquierda', () => {
    expect(quantityDigits('3a')).toBe('3');
    expect(quantityDigits('05')).toBe('5');
    expect(quantityDigits('0')).toBe('');
  });

  it('nunca pasa del stock ni baja de 1', () => {
    expect(quantityValue('3', 5)).toBe(3);
    expect(quantityValue('9', 2)).toBe(2);
    expect(quantityValue('1', 0)).toBe(1);
  });
});
