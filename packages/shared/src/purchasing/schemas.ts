import { z } from 'zod';

const id = z.string().trim().min(1).max(64);
const quantity = z.number().int('La cantidad debe ser entera').min(1, 'La cantidad debe ser mayor a 0').max(1_000_000);
const flag = z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]);

export const ORDER_STATUSES = ['ORDERED', 'PARTIAL', 'RECEIVED', 'CANCELLED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  ORDERED: 'Pedido realizado',
  PARTIAL: 'Recibido parcialmente',
  RECEIVED: 'Recibido',
  CANCELLED: 'Cancelado',
};

/** Orders whose goods have not fully arrived (their products show "Pedido realizado"). */
export const OPEN_ORDER_STATUSES = ['ORDERED', 'PARTIAL'] as const satisfies readonly OrderStatus[];

const unique = (values: string[]) => new Set(values).size === values.length;
const emptyToUndefined = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

/**
 * Pedido DE CONTADO (2026-12-09, decisión del usuario): el proveedor no da crédito y se le paga al hacer el pedido, antes de que
 * llegue la mercancía. Con esto se crea, en la misma transacción, la factura del pedido con su valor REAL (amount) y, si se indica
 * `payFromAccountId`, se paga de una vez desde esa cuenta (sin saldo no sale plata; con la caja de hoy cerrada no se paga).
 */
export const orderPrepaymentSchema = z
  .object({
    amount: z.number().int('Usa pesos enteros, sin decimales').min(1, 'Escribe el valor de la factura').max(1_000_000_000, 'El valor es demasiado grande'),
    invoiceDate: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)')
        .optional(),
    ),
    reference: z.preprocess(emptyToUndefined, z.string().trim().max(60).optional()),
    payFromAccountId: z.preprocess(emptyToUndefined, id.optional()),
  })
  .strict();
export type OrderPrepaymentInput = z.infer<typeof orderPrepaymentSchema>;

export const purchaseOrderCreateSchema = z
  .object({
    supplierId: id,
    notes: z.string().trim().min(1).max(300).optional(),
    lines: z
      .array(z.object({ productId: id, quantity }).strict())
      .min(1, 'Agrega al menos un producto')
      .max(300),
    prepayment: orderPrepaymentSchema.optional(),
  })
  .strict()
  .refine((v) => unique(v.lines.map((l) => l.productId)), { path: ['lines'], message: 'Hay productos repetidos en el pedido' });
export type PurchaseOrderCreateInput = z.infer<typeof purchaseOrderCreateSchema>;

/**
 * Precio BRUTO por unidad con el que llegó la mercancía (el «valor unitario» de la factura del proveedor, antes de su descuento).
 * Opcional: si no viene, se usa el precio bruto actual del producto. Con él se crea el lote y se calcula el costo real.
 */
export const receivedCostGross = z.number().int('Usa pesos enteros, sin decimales').min(1, 'Escribe el precio bruto').max(1_000_000_000);

/** What the supplier delivered per line. More than ordered is fine (the extra only adds stock). `closeRest` = the supplier will not send what is still missing. */
const receivedLine = z
  .object({
    lineId: id,
    quantity: z.number().int('La cantidad debe ser entera').min(0, 'No puede ser negativa').max(1_000_000),
    closeRest: z.boolean().default(false),
    costGross: receivedCostGross.optional(),
  })
  .strict();

/** A product that arrived but was not in the order (it is added to it already received). */
const extraLine = z.object({ productId: id, quantity, costGross: receivedCostGross.optional() }).strict();

export const purchaseOrderReceiveSchema = z
  .object({
    lines: z.array(receivedLine).max(300).default([]),
    extraLines: z.array(extraLine).max(50).default([]),
    /**
     * Flete de la factura, SIN IVA (2026-12-11, decisión del usuario; a veces no lo cobran: vacío o 0). Se suma con su IVA a la
     * factura del pedido y cuenta como gasto del día en el cierre de caja.
     */
    freight: z.number().int('Usa pesos enteros, sin decimales').min(0, 'No puede ser negativo').max(100_000_000).default(0),
  })
  .strict()
  .refine((v) => v.freight === 0 || v.lines.some((l) => l.quantity > 0) || v.extraLines.length > 0, {
    path: ['freight'],
    message: 'El flete va con la mercancía que llegó: registra al menos un producto recibido',
  })
  .refine((v) => unique(v.lines.map((l) => l.lineId)), { path: ['lines'], message: 'Hay líneas repetidas' })
  .refine((v) => unique(v.extraLines.map((l) => l.productId)), { path: ['extraLines'], message: 'Hay productos repetidos' })
  .refine((v) => v.lines.some((l) => l.quantity > 0 || l.closeRest) || v.extraLines.length > 0, {
    path: ['lines'],
    message: 'No hay nada que registrar: indica una cantidad o marca un producto como «no llegó»',
  });
export type PurchaseOrderReceiveInput = z.infer<typeof purchaseOrderReceiveSchema>;

export const orderListQuerySchema = z
  .object({
    status: z.enum(ORDER_STATUSES).optional(),
    open: flag.optional(),
    supplierId: id.optional(),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
export type OrderListQuery = z.infer<typeof orderListQuerySchema>;

export const suggestionsQuerySchema = z.object({ includeShortfall: flag.default(false) }).strict();
export type SuggestionsQuery = z.infer<typeof suggestionsQuerySchema>;

export const orderIdParamSchema = z.object({ id }).strict();

/** 12 -> "PED-000012". */
export const formatOrderCode = (number: number): string => `PED-${String(number).padStart(6, '0')}`;
