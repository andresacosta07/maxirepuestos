export const MOVEMENT_TYPES = ['INITIAL', 'IN', 'OUT', 'ADJUST_IN', 'ADJUST_OUT'] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** Types a user may register by hand (INITIAL is created by the system with a new product). */
export const MANUAL_MOVEMENT_TYPES = ['IN', 'OUT', 'ADJUST_IN', 'ADJUST_OUT'] as const;

export const MOVEMENT_TYPE_LABELS: Record<MovementType, string> = {
  INITIAL: 'Inventario inicial',
  IN: 'Entrada',
  OUT: 'Salida',
  ADJUST_IN: 'Ajuste (+)',
  ADJUST_OUT: 'Ajuste (−)',
};

const NEGATIVE_TYPES: ReadonlySet<MovementType> = new Set(['OUT', 'ADJUST_OUT']);

/** Business-rule error for stock operations; the message is shown to the user (Spanish). */
export class StockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StockError';
  }
}

export interface MovementResult {
  signedDelta: number;
  stockAfter: number;
}

/**
 * Single source of truth for the kardex arithmetic.
 * Stock can NEVER end up negative: throws StockError instead.
 */
export function computeMovement(stockBefore: number, type: MovementType, quantity: number): MovementResult {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new StockError('La cantidad debe ser un número entero mayor a 0');
  }
  if (!Number.isInteger(stockBefore) || stockBefore < 0) {
    throw new StockError('El stock actual es inválido');
  }

  const signedDelta = NEGATIVE_TYPES.has(type) ? -quantity : quantity;
  const stockAfter = stockBefore + signedDelta;
  if (stockAfter < 0) {
    throw new StockError(`Stock insuficiente: hay ${stockBefore} y se intenta sacar ${quantity}`);
  }
  return { signedDelta, stockAfter };
}
