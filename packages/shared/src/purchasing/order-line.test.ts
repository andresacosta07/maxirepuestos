import { describe, expect, it } from 'vitest';
import { linePending, pendingOf } from './order-line';

describe('lo que falta por llegar de un pedido', () => {
  it('pedido menos recibido', () => {
    expect(linePending({ quantityOrdered: 5, quantityReceived: 2, isClosed: false })).toBe(3);
  });

  it('una línea cerrada («no llegó») ya no espera nada', () => {
    expect(linePending({ quantityOrdered: 5, quantityReceived: 2, isClosed: true })).toBe(0);
  });

  it('lo recibido de más no da un pendiente negativo', () => {
    expect(linePending({ quantityOrdered: 2, quantityReceived: 4, isClosed: false })).toBe(0);
  });

  it('suma varias líneas', () => {
    expect(
      pendingOf([
        { quantityOrdered: 5, quantityReceived: 2, isClosed: false },
        { quantityOrdered: 3, quantityReceived: 0, isClosed: true },
        { quantityOrdered: 1, quantityReceived: 0, isClosed: false },
      ]),
    ).toBe(4);
  });
});
