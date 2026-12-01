import type { Prisma } from '@prisma/client';
import {
  formatSaleCode,
  paidByAccount,
  productDetail,
  productName,
  type SaleChannel,
  type SaleDetail,
  type SaleLineType,
  type SaleStatus,
  type SaleSummary,
} from '@maxi/shared';

/**
 * Lo que muestra una venta a quienes pueden leerla (administrador y vendedor).
 * El costo y el precio de lista guardados en cada línea (unitCost / listPrice) NUNCA se seleccionan aquí.
 */
export const SALE_SELECT = {
  id: true,
  number: true,
  createdAt: true,
  total: true,
  laborTotal: true,
  mechanicTotal: true,
  paidTotal: true,
  channel: true,
  commission: true,
  status: true,
  customerName: true,
  customerPhone: true,
  vehiclePlate: true,
  vehicleModel: true,
  notes: true,
  voidedAt: true,
  voidReason: true,
  user: { select: { name: true } },
  mechanic: { select: { id: true, name: true } },
  lines: {
    select: {
      id: true,
      type: true,
      productId: true,
      description: true,
      quantity: true,
      unitPrice: true,
      lineTotal: true,
      mechanicShare: true,
      // Para mostrar el NOMBRE del repuesto (categoría y aplicación) y debajo marca/referencia; nunca el costo.
      product: {
        select: {
          manufacturerRef: true,
          applicationText: true,
          brand: { select: { name: true } },
          category: { select: { name: true } },
          position: { select: { name: true } },
          side: { select: { name: true } },
        },
      },
    },
    orderBy: { id: 'asc' },
  },
  payments: {
    select: { id: true, amount: true, createdAt: true, account: { select: { id: true, name: true } }, user: { select: { name: true } } },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.SaleSelect;

/** Las columnas de la lista del historial (sin líneas ni pagos: los trae el detalle). */
export const SALE_LIST_SELECT = {
  id: true,
  number: true,
  createdAt: true,
  status: true,
  customerName: true,
  customerPhone: true,
  vehiclePlate: true,
  vehicleModel: true,
  total: true,
  laborTotal: true,
  mechanicTotal: true,
  paidTotal: true,
  channel: true,
  commission: true,
  user: { select: { name: true } },
  // Cómo se pagó cada venta (cuenta y monto), para la columna «Pagado con».
  payments: { select: { amount: true, account: { select: { id: true, name: true } } }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.SaleSelect;

type SaleListRow = Prisma.SaleGetPayload<{ select: typeof SALE_LIST_SELECT }>;

export function serializeSaleSummary(row: SaleListRow): SaleSummary {
  return {
    id: row.id,
    code: formatSaleCode(row.number),
    createdAt: row.createdAt.toISOString(),
    status: row.status as SaleStatus,
    seller: row.user.name,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    vehiclePlate: row.vehiclePlate,
    vehicleModel: row.vehicleModel,
    total: row.total,
    laborTotal: row.laborTotal,
    mechanicTotal: row.mechanicTotal,
    paidTotal: row.paidTotal,
    channel: row.channel as SaleChannel,
    commission: row.commission,
    balance: row.total - row.paidTotal,
    paidBy: paidByAccount(row.payments),
  };
}

type SaleRow = Prisma.SaleGetPayload<{ select: typeof SALE_SELECT }>;
type SaleLineRow = SaleRow['lines'][number];

/**
 * Una línea como la ve la persona: un repuesto se nombra por su categoría y aplicación (con marca y referencia debajo), aunque la
 * venta sea vieja y su descripción guardada diga solo «MARCA REFERENCIA»; la mano de obra y los repuestos de segunda, por su descripción.
 */
function serializeLine({ product, ...line }: SaleLineRow): SaleDetail['lines'][number] {
  const named = product
    ? {
        name: productName({ category: product.category.name, application: product.applicationText }),
        detail: productDetail({ brand: product.brand.name, ref: product.manufacturerRef, position: product.position?.name, side: product.side?.name }),
      }
    : { name: line.description, detail: null };
  return { ...line, ...named, type: line.type as SaleLineType };
}

export function serializeSale(row: SaleRow): SaleDetail {
  return {
    id: row.id,
    number: row.number,
    code: formatSaleCode(row.number),
    createdAt: row.createdAt.toISOString(),
    status: row.status as SaleStatus,
    seller: row.user.name,
    mechanic: row.mechanic,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    vehiclePlate: row.vehiclePlate,
    vehicleModel: row.vehicleModel,
    notes: row.notes,
    total: row.total,
    laborTotal: row.laborTotal,
    /** La mitad de la mano de obra del mecánico (el vendedor puede verla). */
    mechanicTotal: row.mechanicTotal,
    shopLaborTotal: row.laborTotal - row.mechanicTotal,
    paidTotal: row.paidTotal,
    channel: row.channel as SaleChannel,
    commission: row.commission,
    balance: row.total - row.paidTotal,
    paidBy: paidByAccount(row.payments),
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
    lines: row.lines.map(serializeLine),
    payments: row.payments.map((p) => ({ id: p.id, amount: p.amount, createdAt: p.createdAt.toISOString(), account: p.account, user: p.user.name })),
  };
}
