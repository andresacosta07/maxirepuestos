import { describe, expect, it } from 'vitest';
import { insufficientFunds, outflowsByAccount } from './funds';

const clean = (text: string | null) => text?.replace(/\s/g, ' ');

describe('sin saldo no sale plata', () => {
  it('alcanza justo o de sobra: no hay problema', () => {
    expect(insufficientFunds('Efectivo', 100_000, 100_000)).toBeNull();
    expect(insufficientFunds('Efectivo', 100_000, 1)).toBeNull();
  });

  it('no alcanza: dice cuánto tiene y cuánto sale', () => {
    expect(clean(insufficientFunds('Nequi Andres', 584_000, 2_620_000))).toBe(
      'Nequi Andres no tiene saldo suficiente: tiene $ 584.000 y salen $ 2.620.000. Elige otra cuenta o pasa plata a esta con un traslado.',
    );
  });

  it('una cuenta vacía o en negativo no deja sacar nada', () => {
    expect(clean(insufficientFunds('Cuenta Juan', 0, 1))).toBe(
      'Cuenta Juan no tiene saldo suficiente: tiene $ 0. Elige otra cuenta o pasa plata a esta con un traslado.',
    );
    expect(insufficientFunds('Cuenta Juan', -5_000, 1)).not.toBeNull();
  });

  it('suma lo que sale de cada cuenta (las entradas no cuentan)', () => {
    const out = outflowsByAccount([
      { accountId: 'efectivo', amount: -5_000 },
      { accountId: 'nequi', amount: 50_000 },
      { accountId: 'efectivo', amount: -3_000 },
    ]);
    expect([...out]).toEqual([['efectivo', 8_000]]);
  });
});
