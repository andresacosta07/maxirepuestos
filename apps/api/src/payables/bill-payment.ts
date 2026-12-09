import { UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { assertEditableDay } from '../cash/cash-rules';
import { assertFunds, readSettings } from '../cash/cash-ledger';

type Tx = Prisma.TransactionClient;

/**
 * La salida de plata de un pago de factura (la usan «Pagar» en Cuentas por pagar y el pedido de contado): la cuenta debe estar
 * activa, el día abierto y con saldo (sin saldo no sale plata). Crea el movimiento BILL_PAYMENT; quien llama actualiza la factura y
 * audita, todo en la MISMA transacción.
 */
export async function recordBillPayment(
  tx: Tx,
  input: { payableId: string; accountId: string; amount: number; day: string; note: string; userId: string },
): Promise<{ entryId: string }> {
  const account = await tx.paymentAccount.findFirst({ where: { id: input.accountId, isActive: true }, select: { id: true } });
  if (!account) throw new UnprocessableEntityException('La cuenta no existe o está desactivada');
  const openingDate = await assertEditableDay(tx, await readSettings(tx), input.day);
  await assertFunds(tx, openingDate, input.day, new Map([[account.id, input.amount]]));
  const entry = await tx.cashEntry.create({
    data: {
      day: input.day,
      type: 'BILL_PAYMENT',
      accountId: account.id,
      amount: -input.amount,
      note: input.note,
      source: 'MANUAL',
      payableId: input.payableId,
      createdById: input.userId,
    },
    select: { id: true },
  });
  return { entryId: entry.id };
}
