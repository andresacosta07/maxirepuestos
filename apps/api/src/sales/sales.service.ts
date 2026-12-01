import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  MECHANIC_SHARE,
  bogotaDay,
  buildReceipt,
  collectedByAccount,
  buildSearchText,
  formatCop,
  formatSaleCode,
  lineTotal,
  profitOf,
  receiptFileName,
  saleStatusFor,
  saleTotals,
  searchTerms,
  savedSaleProfit,
  splitLabor,
  type PriceCheckInput,
  type SaleChannel,
  type SaleCreateInput,
  type SaleListQuery,
  type SalePaymentCreateInput,
  type SaleProfitResponse,
  type SalesCollected,
  type SalesCollectedQuery,
  type SaleStatus,
  type SaleVoidInput,
  type RegisterStatus,
} from '@maxi/shared';
import { AuditService } from '../audit/audit.service';
import { assertRegisterOpen, isRegisterClosed, today } from '../cash/cash-rules';
import { currentUser } from '../auth/request-context';
import { dayRange } from '../common/day-range';
import { guarded } from '../common/prisma-errors';
import { StockService } from '../inventory/stock.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildReceiptPdf } from './receipt-pdf';
import { SALE_LIST_SELECT, SALE_SELECT, serializeSale, serializeSaleSummary } from './sale-serializer';

type Tx = Prisma.TransactionClient;

const label = (p: { brand: { name: string }; manufacturerRef: string }): string => `${p.brand.name} ${p.manufacturerRef}`;

/** Si el producto tiene un costo registrado (los productos viejos pueden no tenerlo). */
const hasCost = (cost: number | null): cost is number => cost !== null && cost > 0;

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly stock: StockService,
  ) {}

  /** Lo que la pantalla necesita para armar una venta: el mecánico predeterminado y las cuentas a las que puede ir un pago. */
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
   * Utilidad si un repuesto se vende a este precio. El vendedor la ve mientras edita el precio (decisión del dueño); se pide
   * de a un repuesto. El vendedor no puede vender por debajo del costo (sin pérdida) ni un repuesto sin costo registrado.
   */
  async priceCheck(input: PriceCheckInput) {
    const product = await this.prisma.product.findFirst({ where: { id: input.productId, isActive: true }, select: { salePrice: true, costWithIva: true } });
    if (!product) throw new NotFoundException('Producto no encontrado');
    const user = currentUser();
    // Con la utilidad se puede deducir el costo (el dueño decidió mostrarla igual, M-1 de AUDITORIA.md): cada consulta del
    // vendedor queda registrada, para notar si se abusa. El registro nunca tiene el costo ni la utilidad.
    if (user?.role === 'VENDEDOR') {
      await this.audit.log({ entity: 'Product', entityId: input.productId, action: 'PRICE_CHECK', userId: user.id, changes: { unitPrice: input.unitPrice } });
    }
    const profit = profitOf(input.unitPrice, product.costWithIva ?? 0);
    return {
      listPrice: product.salePrice,
      profitAmount: profit.amount,
      profitPct: profit.pct,
      allowed: user?.role === 'ADMIN' || (hasCost(product.costWithIva) && profit.amount >= 0),
    };
  }

  /** El historial: lo más reciente primero; se busca por cliente, teléfono, placa, modelo o consecutivo (con o sin guion), día y estado. */
  async list(query: SaleListQuery) {
    const range = dayRange(query.from, query.to);
    // «ven-000001» y «abc-123» se guardan sin guion, así que la búsqueda también lo quita.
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

  /**
   * Lo cobrado por cuenta en un período, con la MISMA regla del cierre de caja: los pagos por el día en que se recibieron
   * (también abonos de ventas de días anteriores) y, en Mercado Libre, el neto. Para comparar fácil con el cierre.
   */
  async collected(query: SalesCollectedQuery): Promise<SalesCollected> {
    const range = dayRange(query.from, query.to);
    const [rows, sold] = await Promise.all([
      this.prisma.salePayment.findMany({
        where: { createdAt: range },
        select: {
          amount: true,
          fee: true,
          account: { select: { id: true, name: true, kind: true, sortOrder: true } },
          sale: { select: { createdAt: true, status: true } },
        },
      }),
      // Lo vendido en el período (sin anuladas), para el cuadre «vendido → entró a las cuentas».
      this.prisma.sale.aggregate({ where: { createdAt: range, status: { not: 'VOID' } }, _sum: { total: true }, _count: true }),
    ]);
    return collectedByAccount(
      rows.map((r) => ({
        accountId: r.account.id,
        accountName: r.account.name,
        accountKind: r.account.kind,
        sortOrder: r.account.sortOrder,
        amount: r.amount,
        fee: r.fee,
        saleDay: bogotaDay(r.sale.createdAt),
        saleVoided: r.sale.status === 'VOID',
      })),
      query.from,
      query.to,
      { total: sold._sum.total ?? 0, count: sold._count },
    );
  }

  /** Un abono a una venta a crédito; la venta pasa a PAGADA cuando el saldo llega a cero. */
  async addPayment(id: string, input: SalePaymentCreateInput, ip?: string) {
    const user = currentUser();
    if (!user) throw new UnauthorizedException('Inicia sesión para continuar');
    return guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          await assertRegisterOpen(tx, 'PAYMENT');
          const sale = await tx.sale.findUnique({ where: { id }, select: { number: true, status: true, total: true, paidTotal: true } });
          if (!sale) throw new NotFoundException('Venta no encontrada');
          if (sale.status === 'VOID') throw new UnprocessableEntityException('La venta está anulada: no recibe abonos');
          const balance = sale.total - sale.paidTotal;
          if (balance <= 0) throw new UnprocessableEntityException('La venta ya está pagada');
          if (input.amount > balance) throw new UnprocessableEntityException(`El abono no puede superar el saldo pendiente (${formatCop(balance)})`);
          await this.checkAccounts(tx, { payments: [input] });

          const paidTotal = sale.paidTotal + input.amount;
          // Bloqueo optimista: solo si nadie más pagó mientras tanto.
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
   * Anula una venta (solo administrador): los repuestos vuelven al stock con un movimiento y la venta queda en el historial.
   * Lo que el cliente ya había pagado se muestra para devolverlo; el cierre del día lo saca de la caja.
   */
  async voidSale(id: string, input: SaleVoidInput, ip?: string) {
    const user = currentUser();
    if (!user) throw new UnauthorizedException('Inicia sesión para continuar');
    if (user.role !== 'ADMIN') throw new ForbiddenException('Solo un administrador puede anular una venta');
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        await assertRegisterOpen(tx, 'VOID');
        const sale = await tx.sale.findUnique({
          where: { id },
          select: { number: true, status: true, paidTotal: true, lines: { where: { type: 'PRODUCT' }, select: { productId: true, quantity: true } } },
        });
        if (!sale) throw new NotFoundException('Venta no encontrada');
        if (sale.status === 'VOID') throw new UnprocessableEntityException('La venta ya está anulada');
        const code = formatSaleCode(sale.number);

        // ADJUST_IN (no IN): los repuestos devueltos no se deben asignar a pedidos abiertos.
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
   * El comprobante en PDF, hecho al pedirlo y enviado directo al navegador: no se guarda nada en la base ni en el disco.
   * Se arma con los mismos datos que ya ve el vendedor (nunca costos ni la parte del mecánico).
   */
  async receiptPdf(id: string): Promise<{ file: Buffer; filename: string }> {
    const sale = await this.readWith(this.prisma, id);
    return { file: await buildReceiptPdf(buildReceipt(sale)), filename: receiptFileName(sale.code) };
  }

  /**
   * La utilidad real de una venta (solo administrador): lo que ganaron los repuestos sobre su costo, los repuestos de segunda y la
   * mitad de la mano de obra del taller, menos lo que se quedó el marketplace. Lee el costo guardado en cada línea, por eso nunca
   * está en las respuestas del vendedor.
   */
  async profit(id: string): Promise<SaleProfitResponse> {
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
    // La fórmula vive en packages/shared (savedSaleProfit), la misma del cierre de mes y de la estimación del vendedor.
    return { status: sale.status as SaleStatus, channel: sale.channel as SaleChannel, ...savedSaleProfit(sale) };
  }

  /** Si la caja de hoy está cerrada: Ventas avisa y no deja vender, abonar ni anular hasta que un administrador reabra el día. */
  async register(): Promise<RegisterStatus> {
    const day = today();
    return { day, closed: await isRegisterClosed(this.prisma, day) };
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
          await assertRegisterOpen(tx, 'SALE');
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
                    // El libro fiscal conserva cómo era el producto CUANDO se vendió.
                    fiscalBook: product?.fiscalBook ?? false,
                  };
                }),
              },
              // En Mercado Libre el pago (único) llega menos la comisión del marketplace.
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

          // Los repuestos salen del stock por el kardex, en esta misma transacción.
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

  /** Productos activos, con stock suficiente y (para el vendedor) sin precio por debajo del costo. Los mensajes nunca revelan el costo. */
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
      // Sin costo registrado (productos viejos) el vendedor no tiene un mínimo y podría venderlo a $0 (B-6): no lo vende él.
      if (!isAdmin && !hasCost(product.costWithIva)) {
        throw new UnprocessableEntityException(`${label(product)} no tiene costo registrado: pídele al administrador que lo complete antes de venderlo`);
      }
      if (!isAdmin && line.unitPrice < (product.costWithIva ?? 0)) {
        throw new UnprocessableEntityException(`El precio de ${label(product)} está por debajo del mínimo permitido`);
      }
    }
    return products;
  }

  /** Solo las ventas con mano de obra tienen mecánico: el elegido o el predeterminado. */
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
