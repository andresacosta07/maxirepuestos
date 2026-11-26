import type { Prisma } from '@prisma/client';
import { applyReceipt, type ReceiptMatch } from './receipt';
import { recordReceiptDebt } from './receipt-debt';

type Tx = Prisma.TransactionClient;

/**
 * Llegó mercancía (una entrada IN ya registrada en el kardex): se asigna a los pedidos abiertos del producto (el más antiguo
 * primero, o solo `onlyOrderId` si se recibe desde la pantalla del pedido) y lo que se asignó queda como deuda con el proveedor
 * (factura «VALOR ESTIMADO»). Corre en la MISMA transacción del movimiento.
 *
 * Lo llama explícitamente quien registra una entrada de mercancía (movimiento manual IN y recepción de un pedido), no
 * `StockService.applyMovement`, que solo mueve el stock (M-13 de AUDITORIA.md): así ventas, anulaciones, ajustes e importación
 * nunca tocan pedidos ni cuentas por pagar.
 */
export async function receiveGoods(tx: Tx, args: { productId: string; quantity: number; userId: string; onlyOrderId?: string }): Promise<ReceiptMatch[]> {
  const receipts = await applyReceipt(tx, args.productId, args.quantity, args.onlyOrderId);
  await recordReceiptDebt(tx, args.productId, args.userId, receipts);
  return receipts;
}
