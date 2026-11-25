import type { Prisma } from '@prisma/client';
import { formatSaleCode, type SaleChannel, type SaleLineType, type SaleStatus } from '@maxi/shared';

/**
 * What a sale shows to the people who can read it (administrator and salesperson).
 * The cost and list price saved on each line (unitCost / listPrice) are NEVER selected here.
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
    select: { id: true, type: true, productId: true, description: true, quantity: true, unitPrice: true, lineTotal: true, mechanicShare: true },
    orderBy: { id: 'asc' },
  },
  payments: {
    select: { id: true, amount: true, createdAt: true, account: { select: { id: true, name: true } }, user: { select: { name: true } } },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.SaleSelect;

/** The columns of the history list (no lines or payments: the detail loads them). */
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
} satisfies Prisma.SaleSelect;

type SaleListRow = Prisma.SaleGetPayload<{ select: typeof SALE_LIST_SELECT }>;

export function serializeSaleSummary(row: SaleListRow) {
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
  };
}

type SaleRow = Prisma.SaleGetPayload<{ select: typeof SALE_SELECT }>;

export function serializeSale(row: SaleRow) {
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
    /** The mechanic's half of the labor (the salesperson may see it). */
    mechanicTotal: row.mechanicTotal,
    shopLaborTotal: row.laborTotal - row.mechanicTotal,
    paidTotal: row.paidTotal,
    channel: row.channel as SaleChannel,
    commission: row.commission,
    balance: row.total - row.paidTotal,
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
    lines: row.lines.map((line) => ({ ...line, type: line.type as SaleLineType })),
    payments: row.payments.map((p) => ({ id: p.id, amount: p.amount, createdAt: p.createdAt.toISOString(), account: p.account, user: p.user.name })),
  };
}
