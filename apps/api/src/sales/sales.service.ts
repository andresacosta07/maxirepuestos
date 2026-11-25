import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  MECHANIC_SHARE,
  buildReceipt,
  buildSearchText,
  formatCop,
  formatSaleCode,
  lineTotal,
  profitOf,
  receiptFileName,
  saleStatusFor,
  saleTotals,
  searchTerms,
  splitLabor,
  type PriceCheckInput,
  type SaleCreateInput,
  type SaleListQuery,
  type SalePaymentCreateInput,
  type SaleVoidInput,
} from '@maxi/shared';
import { AuditService } from '../audit/audit.service';
import { currentUser } from '../auth/request-context';
import { dayRange } from '../common/day-range';
import { guarded } from '../common/prisma-errors';
import { StockService } from '../inventory/stock.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildReceiptPdf } from './receipt-pdf';
import { SALE_LIST_SELECT, SALE_SELECT, serializeSale, serializeSaleSummary } from './sale-serializer';

type Tx = Prisma.TransactionClient;

const label = (p: { brand: { name: string }; manufacturerRef: string }): string => `${p.brand.name} ${p.manufacturerRef}`;

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly stock: StockService,
  ) {}

  /** What the screen needs to build a sale: the default mechanic and the accounts a payment can go to. */
  async options() {
    const [mechanics, accounts] = await Promise.all([
      this.prisma.mechanic.findMany({
        where: { isActive: true },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
        select: { id: true, name: true, isDefault: true },
      }),
      this.prisma.paymentAccount.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' }, select: { id: true, name: true, kind: true } }),
    ]);
    return { mechanics, accounts, mechanicShare: MECHANIC_SHARE };
  }

  /**
   * Profit if a part is sold at this price. The salesperson sees it while editing the price (owner's decision);
   * it is only asked for one part at a time. A salesperson may not sell below the cost (no loss).
   */
  async priceCheck(input: PriceCheckInput) {
    const product = await this.prisma.product.findFirst({ where: { id: input.productId, isActive: true }, select: { salePrice: true, costWithIva: true } });
    if (!product) throw new NotFoundException('Producto no encontrado');
    const user = currentUser();
    // The profit lets one work out the cost (owner's decision to show it anyway, M-1 of AUDITORIA.md): every check made by a
    // salesperson is recorded, so an unusual number of checks can be noticed. The record never has the cost or the profit.
    if (user?.role === 'VENDEDOR') {
      await this.audit.log({ entity: 'Product', entityId: input.productId, action: 'PRICE_CHECK', userId: user.id, changes: { unitPrice: input.unitPrice } });
    }
    const profit = profitOf(input.unitPrice, product.costWithIva ?? 0);
    return {
      listPrice: product.salePrice,
      profitAmount: profit.amount,
      profitPct: profit.pct,
      allowed: profit.amount >= 0 || user?.role === 'ADMIN',
    };
  }

  /** The history: newest first, searchable by customer, phone, plate, model or consecutive (with or without the dash), day and status. */
  async list(query: SaleListQuery) {
    const range = dayRange(query.from, query.to);
    // "ven-000001" and "abc-123" are stored without the dash, so the search drops it too.
    const terms = searchTerms(query.q ?? '')
      .map((term) => term.replace(/[\s-]/g, ''))
      .filter(Boolean);
    const where: Prisma.SaleWhereInput = {
      ...(query.status && { status: query.status }),
      ...(range && { createdAt: range }),
      ...(terms.length > 0 && { AND: terms.map((term) => ({ searchText: { contains: term } })) }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.sale.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { number: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: SALE_LIST_SELECT,
      }),
      this.prisma.sale.count({ where }),
    ]);
    return { items: rows.map(serializeSaleSummary), total, page: query.page, pageSize: query.pageSize };
  }

  /** A payment (abono) on a credit sale; the sale becomes PAID when the balance reaches zero. */
  async addPayment(id: string, input: SalePaymentCreateInput, ip?: string) {
    const user = currentUser();
    if (!user) throw new UnauthorizedException('Inicia sesión para continuar');
    return guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const sale = await tx.sale.findUnique({ where: { id }, select: { number: true, status: true, total: true, paidTotal: true } });
          if (!sale) throw new NotFoundException('Venta no encontrada');
          if (sale.status === 'VOID') throw new UnprocessableEntityException('La venta está anulada: no recibe abonos');
          const balance = sale.total - sale.paidTotal;
          if (balance <= 0) throw new UnprocessableEntityException('La venta ya está pagada');
          if (input.amount > balance) throw new UnprocessableEntityException(`El abono no puede superar el saldo pendiente (${formatCop(balance)})`);
          await this.checkAccounts(tx, { payments: [input] });

          const paidTotal = sale.paidTotal + input.amount;
          // Optimistic lock: only if nobody else paid in the meantime.
          const updated = await tx.sale.updateMany({
            where: { id, status: 'OPEN', paidTotal: sale.paidTotal },
            data: { paidTotal, status: saleStatusFor(sale.total, paidTotal) },
          });
          if (updated.count !== 1) throw new ConflictException('La venta cambió mientras se registraba el abono. Intenta de nuevo.');
          await tx.salePayment.create({ data: { saleId: id, accountId: input.accountId, amount: input.amount, userId: user.id } });
          await this.audit.log(
            {
              entity: 'Sale',
              entityId: id,
              action: 'PAYMENT',
              userId: user.id,
              ip,
              changes: { code: formatSaleCode(sale.number), amount: input.amount, accountId: input.accountId, balanceAfter: balance - input.amount },
            },
            tx,
          );
          return this.readWith(tx, id);
        }),
      'No se pudo registrar el abono. Intenta de nuevo.',
    );
  }

  /**
   * Voids a sale (administrator only): the parts go back to the stock with a movement and the sale stays in the history.
   * What the customer had already paid is shown so it can be returned; the daily close takes it from the cash.
   */
  async voidSale(id: string, input: SaleVoidInput, ip?: string) {
    const user = currentUser();
    if (!user) throw new UnauthorizedException('Inicia sesión para continuar');
    if (user.role !== 'ADMIN') throw new ForbiddenException('Solo un administrador puede anular una venta');
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const sale = await tx.sale.findUnique({
          where: { id },
          select: { number: true, status: true, paidTotal: true, lines: { where: { type: 'PRODUCT' }, select: { productId: true, quantity: true } } },
        });
        if (!sale) throw new NotFoundException('Venta no encontrada');
        if (sale.status === 'VOID') throw new UnprocessableEntityException('La venta ya está anulada');
        const code = formatSaleCode(sale.number);

        // ADJUST_IN (not IN): returned parts must not be matched against open purchase orders.
        for (const line of sale.lines) {
          if (!line.productId) continue;
          await this.stock.applyMovement(tx, {
            productId: line.productId,
            type: 'ADJUST_IN',
            quantity: line.quantity,
            reason: `Anulación de la venta ${code}`,
            userId: user.id,
            referenceType: 'SALE_VOID',
            referenceId: id,
          });
        }
        await tx.sale.update({ where: { id }, data: { status: 'VOID', voidedAt: new Date(), voidedById: user.id, voidReason: input.reason } });
        await this.audit.log(
          { entity: 'Sale', entityId: id, action: 'VOID', userId: user.id, ip, changes: { code, reason: input.reason, refundDue: sale.paidTotal } },
          tx,
        );
        return this.readWith(tx, id);
      }),
    );
  }

  /**
   * The receipt as a PDF, made on demand and sent straight to the browser: nothing is saved in the database or on disk.
   * It is built from the same data the salesperson already sees (never costs, and never the mechanic's share).
   */
  async receiptPdf(id: string): Promise<{ file: Buffer; filename: string }> {
    const sale = await this.readWith(this.prisma, id);
    return { file: await buildReceiptPdf(buildReceipt(sale)), filename: receiptFileName(sale.code) };
  }

  /**
   * The real profit of a sale (administrator only): what the parts earned over their cost, the used parts, the shop's half of the
   * labor, minus what the marketplace kept. It reads the cost saved on each line, so it is never part of the salesperson's responses.
   */
  async profit(id: string) {
    const sale = await this.prisma.sale.findUnique({
      where: { id },
      select: {
        status: true,
        channel: true,
        commission: true,
        laborTotal: true,
        mechanicTotal: true,
        lines: { select: { type: true, quantity: true, unitPrice: true, lineTotal: true, unitCost: true } },
      },
    });
    if (!sale) throw new NotFoundException('Venta no encontrada');
    const productsProfit = sale.lines.filter((l) => l.type === 'PRODUCT').reduce((sum, l) => sum + (l.unitPrice - (l.unitCost ?? 0)) * l.quantity, 0);
    const usedParts = sale.lines.filter((l) => l.type === 'USED_PART').reduce((sum, l) => sum + l.lineTotal, 0);
    const laborShop = sale.laborTotal - sale.mechanicTotal;
    const gross = productsProfit + usedParts + laborShop;
    return {
      status: sale.status,
      channel: sale.channel,
      productsProfit,
      usedParts,
      laborShop,
      commission: sale.commission,
      gross,
      real: gross - sale.commission,
    };
  }

  async read(id: string) {
    return this.readWith(this.prisma, id);
  }

  async create(input: SaleCreateInput, ip?: string) {
    const user = currentUser();
    if (!user) throw new UnauthorizedException('Inicia sesión para continuar');
    return guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const products = await this.checkProducts(tx, input, user.role === 'ADMIN');
          const mechanicId = await this.resolveMechanic(tx, input);
          await this.checkAccounts(tx, input);

          const totals = saleTotals(input.lines);
          const paidTotal = input.payments.reduce((sum, p) => sum + p.amount, 0);
          const last = await tx.sale.aggregate({ _max: { number: true } });
          const number = (last._max.number ?? 0) + 1;
          const code = formatSaleCode(number);

          const sale = await tx.sale.create({
            data: {
              number,
              userId: user.id,
              mechanicId,
              customerName: input.customerName,
              customerPhone: input.customerPhone,
              vehiclePlate: input.vehiclePlate,
              vehicleModel: input.vehicleModel,
              notes: input.notes,
              searchText: buildSearchText([code, code.replace('-', ''), input.customerName, input.customerPhone, input.vehiclePlate, input.vehicleModel]),
              total: totals.total,
              laborTotal: totals.laborTotal,
              mechanicTotal: totals.mechanicTotal,
              paidTotal,
              channel: input.channel,
              commission: input.channel === 'MERCADO_LIBRE' ? input.commission : 0,
              status: saleStatusFor(totals.total, paidTotal),
              lines: {
                create: input.lines.map((line) => {
                  const product = line.type === 'PRODUCT' ? products.get(line.productId) : undefined;
                  const amount = lineTotal(line);
                  return {
                    type: line.type,
                    productId: product?.id,
                    description: line.type === 'PRODUCT' ? label(products.get(line.productId)!) : line.description,
                    quantity: line.type === 'LABOR' ? 1 : line.quantity,
                    unitPrice: line.unitPrice,
                    lineTotal: amount,
                    unitCost: product?.costWithIva ?? null,
                    listPrice: product?.salePrice ?? null,
                    mechanicShare: line.type === 'LABOR' ? splitLabor(amount).mechanic : 0,
                    // The libro fiscal keeps what the product was WHEN it was sold.
                    fiscalBook: product?.fiscalBook ?? false,
                  };
                }),
              },
              // In Mercado Libre the (single) payment arrives minus the marketplace's commission.
              payments: {
                create: input.payments.map((p) => ({
                  accountId: p.accountId,
                  amount: p.amount,
                  fee: input.channel === 'MERCADO_LIBRE' ? input.commission : 0,
                  userId: user.id,
                })),
              },
            },
            select: { id: true },
          });

          // Parts leave the stock through the kardex, in this same transaction.
          for (const line of input.lines) {
            if (line.type !== 'PRODUCT') continue;
            await this.stock.applyMovement(tx, {
              productId: line.productId,
              type: 'OUT',
              quantity: line.quantity,
              reason: `Venta ${code}`,
              userId: user.id,
              referenceType: 'SALE',
              referenceId: sale.id,
            });
          }

          await this.audit.log(
            {
              entity: 'Sale',
              entityId: sale.id,
              action: 'CREATE',
              userId: user.id,
              ip,
              changes: { code, total: totals.total, paidTotal, lines: input.lines.length, mechanicTotal: totals.mechanicTotal },
            },
            tx,
          );
          return this.readWith(tx, sale.id);
        }),
      'Se registró otra venta al mismo tiempo. Intenta de nuevo.',
    );
  }

  /** Active products, enough stock and (for a salesperson) no price below the cost. Messages never reveal the cost. */
  private async checkProducts(tx: Tx, input: SaleCreateInput, isAdmin: boolean) {
    const ids = input.lines.flatMap((l) => (l.type === 'PRODUCT' ? [l.productId] : []));
    const rows = await tx.product.findMany({
      where: { id: { in: ids }, isActive: true },
      select: { id: true, manufacturerRef: true, brand: { select: { name: true } }, salePrice: true, costWithIva: true, stockOnHand: true, fiscalBook: true },
    });
    const products = new Map(rows.map((p) => [p.id, p]));
    if (rows.length !== ids.length) throw new UnprocessableEntityException('Algún repuesto no existe o está desactivado');

    for (const line of input.lines) {
      if (line.type !== 'PRODUCT') continue;
      const product = products.get(line.productId);
      if (!product) continue;
      if (product.stockOnHand < line.quantity) {
        throw new UnprocessableEntityException(`No hay suficiente stock de ${label(product)}: quedan ${product.stockOnHand}`);
      }
      if (!isAdmin && line.unitPrice < (product.costWithIva ?? 0)) {
        throw new UnprocessableEntityException(`El precio de ${label(product)} está por debajo del mínimo permitido`);
      }
    }
    return products;
  }

  /** Only sales with labor have a mechanic: the chosen one, or the default. */
  private async resolveMechanic(tx: Tx, input: SaleCreateInput): Promise<string | undefined> {
    if (!input.lines.some((l) => l.type === 'LABOR')) return undefined;
    const mechanic = input.mechanicId
      ? await tx.mechanic.findFirst({ where: { id: input.mechanicId, isActive: true }, select: { id: true } })
      : await tx.mechanic.findFirst({ where: { isDefault: true, isActive: true }, select: { id: true } });
    if (!mechanic) throw new UnprocessableEntityException('No hay un mecánico para la mano de obra. Crea o activa uno en Configuración › Mecánicos');
    return mechanic.id;
  }

  private async checkAccounts(tx: Tx, input: { payments: Array<{ accountId: string }> }): Promise<void> {
    const ids = [...new Set(input.payments.map((p) => p.accountId))];
    if (ids.length === 0) return;
    const found = await tx.paymentAccount.count({ where: { id: { in: ids }, isActive: true } });
    if (found !== ids.length) throw new UnprocessableEntityException('Alguna cuenta de pago no existe o está desactivada');
  }

  private async readWith(db: Pick<Tx, 'sale'>, id: string) {
    const row = await db.sale.findUnique({ where: { id }, select: SALE_SELECT });
    if (!row) throw new NotFoundException('Venta no encontrada');
    return serializeSale(row);
  }
}
