import { z } from 'zod';
import { toUpper } from '../inventory/schemas';
import { saleTotals } from './calc';
import { ACCOUNT_KINDS, SALE_CHANNELS, SALE_STATUSES } from './constants';

const id = z.string().trim().min(1).max(64);
const pesos = z.number().int('Usa pesos enteros, sin decimales').min(0, 'No puede ser negativo').max(1_000_000_000, 'El valor es demasiado grande');
const price = pesos.min(1, 'Escribe el valor');
const quantity = z.number().int('La cantidad debe ser entera').min(1, 'La cantidad debe ser mayor a 0').max(10_000);
const description = z.string().trim().min(1, 'Escribe una descripción').max(200).transform(toUpper);

/** An empty text box means "not given". */
const emptyToUndefined = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

const customerName = z.string().trim().min(2, 'Escribe el nombre del cliente').max(100).transform(toUpper);
const phone = z
  .string()
  .trim()
  .transform((value) => value.replace(/\D/g, ''))
  .pipe(z.string().regex(/^\d{7,15}$/, 'El teléfono debe tener entre 7 y 15 números'));
/** Colombian plates: ABC123 (cars) or ABC12D (motorcycles). */
const plate = z
  .string()
  .trim()
  .transform((value) => toUpper(value).replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^[A-Z0-9]{5,7}$/, 'La placa no es válida (ej. ABC123)'));
const vehicleModel = z.string().trim().min(2, 'Escribe el modelo del vehículo').max(100).transform(toUpper);

const productLine = z.object({ type: z.literal('PRODUCT'), productId: id, quantity, unitPrice: pesos }).strict();
const usedPartLine = z.object({ type: z.literal('USED_PART'), description, quantity, unitPrice: price }).strict();
const laborLine = z.object({ type: z.literal('LABOR'), description, unitPrice: price }).strict();
/** Repuesto comprado por fuera para revenderlo: lo que costó (unitCost), a cuánto se vende (unitPrice) y de qué cuenta salió la plata. */
const outsidePartLine = z
  .object({
    type: z.literal('OUTSIDE_PART'),
    description,
    quantity,
    unitCost: pesos.min(1, 'Escribe lo que costó la compra'),
    unitPrice: pesos.min(1, 'Escribe a cuánto se vende el repuesto comprado por fuera'),
    purchaseAccountId: z.string().trim().min(1, 'Elige de qué cuenta salió la plata de la compra').max(64),
  })
  .strict();

const payment = z.object({ accountId: id, amount: price }).strict();

export const saleCreateSchema = z
  .object({
    lines: z
      .array(z.discriminatedUnion('type', [productLine, usedPartLine, laborLine, outsidePartLine]))
      .min(1, 'Agrega al menos un repuesto o un trabajo')
      .max(50, 'Una venta no puede tener más de 50 líneas'),
    /** Only for labor: who gets the mechanic's half. Empty = the default mechanic. */
    mechanicId: z.preprocess(emptyToUndefined, id.optional()),
    customerName: z.preprocess(emptyToUndefined, customerName.optional()),
    customerPhone: z.preprocess(emptyToUndefined, phone.optional()),
    vehiclePlate: z.preprocess(emptyToUndefined, plate.optional()),
    vehicleModel: z.preprocess(emptyToUndefined, vehicleModel.optional()),
    notes: z.preprocess(emptyToUndefined, z.string().trim().max(300).optional()),
    /** El cliente se fue sin dejar datos: no se exigen nombre, teléfono, placa ni modelo (solo si no queda saldo por pagar). */
    noCustomerData: z.boolean().default(false),
    /** What the customer pays now. Less than the total = credit (the sale stays open). */
    payments: z.array(payment).max(10).default([]),
    /** Mercado Libre: sold through the marketplace, which keeps commission out of the payment. */
    channel: z.enum(SALE_CHANNELS).default('SHOP'),
    commission: pesos.default(0),
  })
  .strict()
  .superRefine((sale, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });

    const productIds = sale.lines.flatMap((l) => (l.type === 'PRODUCT' ? [l.productId] : []));
    if (new Set(productIds).size !== productIds.length) issue('lines', 'Hay un repuesto repetido: súmale la cantidad a la misma línea');

    const { total } = saleTotals(sale.lines);
    if (total <= 0) issue('lines', 'El total de la venta debe ser mayor a 0');

    const paid = sale.payments.reduce((sum, p) => sum + p.amount, 0);
    if (paid > total) issue('payments', 'Los pagos superan el total de la venta');

    if (sale.channel === 'SHOP' && sale.commission > 0) issue('commission', 'La comisión solo aplica a las ventas de Mercado Libre');
    if (sale.channel === 'MERCADO_LIBRE') {
      if (sale.payments.length !== 1 || paid !== total) issue('payments', 'Una venta de Mercado Libre se paga completa, con una sola cuenta');
      if (sale.commission >= total) issue('commission', 'La comisión debe ser menor al valor de la venta');
    }

    // Labor needs the full customer + vehicle record; credit needs at least a way to reach the customer.
    const hasLabor = sale.lines.some((l) => l.type === 'LABOR');
    const owes = paid < total;
    // Sin datos del cliente solo se puede si no debe nada: a quien queda debiendo hay que saber cómo encontrarlo.
    if (sale.noCustomerData && owes) issue('noCustomerData', 'Con saldo por pagar no se puede omitir el nombre y el teléfono del cliente');
    if (sale.noCustomerData) return;
    if (hasLabor || owes) {
      const why = hasLabor ? 'es obligatorio cuando hay mano de obra' : 'es obligatorio cuando queda saldo por pagar';
      if (!sale.customerName) issue('customerName', `El nombre del cliente ${why}`);
      if (!sale.customerPhone) issue('customerPhone', `El teléfono del cliente ${why}`);
    }
    if (hasLabor) {
      if (!sale.vehiclePlate) issue('vehiclePlate', 'La placa es obligatoria cuando hay mano de obra');
      if (!sale.vehicleModel) issue('vehicleModel', 'El modelo del vehículo es obligatorio cuando hay mano de obra');
    }
  });
export type SaleCreateInput = z.infer<typeof saleCreateSchema>;

/** "What would my profit be if I sold this part at this price?" (asked while the salesperson edits a price). */
export const priceCheckSchema = z.object({ productId: id, unitPrice: pesos }).strict();
export type PriceCheckInput = z.infer<typeof priceCheckSchema>;

// ---------- Settings (administrator): mechanics and payment accounts ----------

const personName = z.string().trim().min(2, 'Escribe el nombre').max(80);

export const mechanicCreateSchema = z.object({ name: personName, isDefault: z.boolean().optional() }).strict();
export const mechanicUpdateSchema = z
  .object({ name: personName.optional(), isActive: z.boolean().optional(), isDefault: z.boolean().optional() })
  .strict()
  .refine((v) => Object.values(v).some((value) => value !== undefined), 'Indica al menos un valor para cambiar');
export type MechanicCreateInput = z.infer<typeof mechanicCreateSchema>;
export type MechanicUpdateInput = z.infer<typeof mechanicUpdateSchema>;

export const accountCreateSchema = z.object({ name: personName, kind: z.enum(ACCOUNT_KINDS).default('DIGITAL') }).strict();
export const accountUpdateSchema = z
  .object({ name: personName.optional(), isActive: z.boolean().optional() })
  .strict()
  .refine((v) => Object.values(v).some((value) => value !== undefined), 'Indica al menos un valor para cambiar');
export type AccountCreateInput = z.infer<typeof accountCreateSchema>;
export type AccountUpdateInput = z.infer<typeof accountUpdateSchema>;

// ---------- History, payments on credit and voiding ----------

const calendarDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');

/** Search the sales by customer name, phone, plate, model or consecutive (with or without the dash), by day and by status. */
export const saleListQuerySchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    from: calendarDay.optional(),
    to: calendarDay.optional(),
    status: z.enum(SALE_STATUSES).optional(),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
export type SaleListQuery = z.infer<typeof saleListQuerySchema>;

/** A payment (abono) on a sale that still owes money. */
export const salePaymentCreateSchema = payment;
export type SalePaymentCreateInput = z.infer<typeof salePaymentCreateSchema>;

/** Voiding is the correction: only an administrator, always with a reason. */
export const saleVoidSchema = z
  .object({
    reason: z.string().trim().min(3, 'Escribe el motivo de la anulación').max(200),
  })
  .strict();
export type SaleVoidInput = z.infer<typeof saleVoidSchema>;
