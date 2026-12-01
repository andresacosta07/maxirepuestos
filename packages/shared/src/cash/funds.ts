import { formatCop } from '../format';

/**
 * SIN SALDO NO SALE PLATA (decisión del usuario 2026-12-01): un pago de factura, gasto, comisión, retiro, traslado o ajuste no
 * puede dejar una cuenta en negativo según los libros. `available` = lo que tiene la cuenta; `amount` = lo que saldría (positivo).
 * Devuelve el mensaje para la persona, o null si alcanza. La API lo exige y la pantalla lo avisa antes de guardar.
 */
export function insufficientFunds(account: string, available: number, amount: number): string | null {
  if (amount <= available) return null;
  const has = available > 0 ? `tiene ${formatCop(available)} y salen ${formatCop(amount)}` : `tiene ${formatCop(available)}`;
  return `${account} no tiene saldo suficiente: ${has}. Elige otra cuenta o pasa plata a esta con un traslado.`;
}

/** Lo que sale de cada cuenta (positivo) con unos movimientos con signo: solo cuentan los negativos. */
export function outflowsByAccount(movements: ReadonlyArray<{ accountId: string; amount: number }>): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of movements) if (m.amount < 0) out.set(m.accountId, (out.get(m.accountId) ?? 0) - m.amount);
  return out;
}
