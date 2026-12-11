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
  outflowsByAccount,
  costBreakdownOf,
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
import { assertFunds, readSettings } from '../cash/cash-ledger';
import { assertEditableDay, assertRegisterOpen, isRegisterClosed, today } from '../cash/cash-rules';
import { currentUser } from '../auth/request-context';
import { dayRange } from '../common/day-range';
import { guarded } from '../common/prisma-errors';
import { StockService } from '../inventory/stock.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildReceiptPdf } from './receipt-pdf';
import { SALE_CASH_SELECT, SALE_LIST_SELECT, SALE_SELECT, serializeCashMovements, serializeSale, serializeSaleSummary } from './sale-serializer';

type Tx = Prisma.TransactionClient;
type OutsidePartLine = Extract<SaleCreateInput['lines'][number], { type: 'OUTSIDE_PART' }>;
const isOutsidePart = (line: SaleCreateInput['lines'][number]): line is OutsidePartLine => line.type === 'OUTSIDE_PART';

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
    const product = await this.prisma.product.findFirst({
      where: { id: input.productId, isActive: true },
      select: { salePrice: true, costWithIva: true, costGross: true, costNet: true },
    });
    if (!product) throw new NotFoundException('Producto no encontrado');
    const user = currentUser();
    // Con la utilidad se puede deducir el costo (el dueño decidió mostrarla igual, M-1 de AUDITORIA.md): cada consulta del
    // vendedor queda registrada, para notar si se abusa. El registro nunca tiene el costo ni la utilidad.
    if (user?.role === 'VENDEDOR') {
      await this.audit.log({ entity: 'Product', entityId: input.productId, action: 'PRICE_CHECK', userId: user.id, changes: { unitPrice: input.unitPrice } });
    }
    const profit = profitOf(input.unitPrice, product.costWithIva ?? 0);
    const isAdmin = user?.role === 'ADMIN';
    return {
      listPrice: product.salePrice,
      profitAmount: profit.amount,
      profitPct: profit.pct,
      allowed: isAdmin || (hasCost(product.costWithIva) && profit.amount >= 0),
      // El desglose del costo (bruto, descuento, neto, IVA) es SOLO del administrador: al vendedor nunca se le manda.
      ...(isAdmin && { costBreakdown: costBreakdownOf(product) }),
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
        // Repuestos comprados por fuera: siempre se da por devuelta la compra al proveedor (decisión del usuario 2026-12-03), así que esa
        // plata vuelve hoy a la cuenta de la compra.
        const purchaseReturned = await this.returnPurchases(tx, { saleId: id, code, userId: user.id });
        await this.audit.log(
          {
            entity: 'Sale',
            entityId: id,
            action: 'VOID',
            userId: user.id,
            ip,
            changes: { code, reason: input.reason, refundDue: sale.paidTotal, ...(purchaseReturned > 0 && { purchaseReturned }) },
          },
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
          await this.checkOutsideParts(tx, input.lines.filter(isOutsidePart), user.role === 'ADMIN');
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

          // Línea por línea, en orden: los repuestos salen del stock por el kardex (en esta misma transacción) y la línea guarda el
          // costo REAL de lo que salió, del lote más antiguo primero (lotes, 2026-12-11). Las líneas son de solo inserción: por eso
          // se crean después de descontar el stock.
          for (const line of input.lines) {
            const product = line.type === 'PRODUCT' ? products.get(line.productId) : undefined;
            let unitCost: number | null = line.type === 'OUTSIDE_PART' ? line.unitCost : null;
            if (line.type === 'PRODUCT') {
              const out = await this.stock.applyMovement(tx, {
                productId: line.productId,
                type: 'OUT',
                quantity: line.quantity,
                reason: `Venta ${code}`,
                userId: user.id,
                referenceType: 'SALE',
                referenceId: sale.id,
              });
              unitCost = out.unitCost;
            }
            const amount = lineTotal(line);
            await tx.saleLine.create({
              data: {
                saleId: sale.id,
                type: line.type,
                productId: product?.id,
                description: line.type === 'PRODUCT' ? label(products.get(line.productId)!) : line.description,
                quantity: line.type === 'LABOR' ? 1 : line.quantity,
                unitPrice: line.unitPrice,
                lineTotal: amount,
                // PRODUCT: el costo de lo que salió de los lotes. OUTSIDE_PART: lo que costó la compra (por unidad).
                unitCost,
                listPrice: product?.salePrice ?? null,
                purchaseAccountId: line.type === 'OUTSIDE_PART' ? line.purchaseAccountId : null,
                mechanicShare: line.type === 'LABOR' ? splitLabor(amount).mechanic : 0,
                // El libro fiscal conserva cómo era el producto CUANDO se vendió.
                fiscalBook: product?.fiscalBook ?? false,
              },
            });
          }

          // Los repuestos comprados por fuera: la plata de la compra sale de su cuenta, en esta misma transacción.
          const outsideParts = await this.recordOutsidePurchases(tx, { saleId: sale.id, code, userId: user.id, input });

          await this.audit.log(
            {
              entity: 'Sale',
              entityId: sale.id,
              action: 'CREATE',
              userId: user.id,
              ip,
              changes: {
                code,
                total: totals.total,
                paidTotal,
                lines: input.lines.length,
                mechanicTotal: totals.mechanicTotal,
                ...(outsideParts > 0 && { outsideParts }),
              },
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

  /**
   * Repuestos comprados por fuera: la cuenta de la compra existe y está activa y, para el vendedor, el precio de venta no queda por
   * debajo de lo que costó (él mismo escribió ese costo, así que el mensaje puede decirlo). El administrador puede vender con pérdida.
   */
  private async checkOutsideParts(tx: Tx, lines: readonly OutsidePartLine[], isAdmin: boolean): Promise<void> {
    if (lines.length === 0) return;
    for (const line of lines) {
      if (!isAdmin && line.unitPrice < line.unitCost) {
        throw new UnprocessableEntityException(
          `El precio de venta de ${line.description} no puede ser menor a lo que costó la compra (${formatCop(line.unitCost)})`,
        );
      }
    }
    const ids = [...new Set(lines.map((l) => l.purchaseAccountId))];
    const found = await tx.paymentAccount.count({ where: { id: { in: ids }, isActive: true } });
    if (found !== ids.length) throw new UnprocessableEntityException('La cuenta de donde salió la compra no existe o está desactivada');
  }

  /**
   * LA PLATA DE LOS REPUESTOS COMPRADOS POR FUERA (2026-12-03, decisión del usuario). Un movimiento PART_PURCHASE por línea, de la
   * cuenta de la compra, en la misma transacción de la venta (sin saldo no sale plata). No hay traslados automáticos: la compra baja
   * la cuenta de donde salió y el pago del cliente sube la cuenta donde entró, que es lo que realmente pasó.
   * Devuelve cuántas líneas por fuera tenía la venta.
   */
  private async recordOutsidePurchases(tx: Tx, sale: { saleId: string; code: string; userId: string; input: SaleCreateInput }): Promise<number> {
    const purchases = sale.input.lines.filter(isOutsidePart);
    if (purchases.length === 0) return 0;

    const settings = await readSettings(tx);
    if (!settings.openingDate) {
      throw new UnprocessableEntityException(
        'Para registrar una compra por fuera primero hay que escribir los saldos iniciales en Cierre de caja (lo hace un administrador)',
      );
    }
    const day = today();
    const openingDate = await assertEditableDay(tx, settings, day);

    const spent = purchases.map((l) => ({ accountId: l.purchaseAccountId, amount: l.unitCost * l.quantity }));
    // La venta y sus pagos ya están guardados: si el cliente pagó a la misma cuenta de la compra, esa plata ya cuenta.
    await assertFunds(tx, openingDate, day, outflowsByAccount(spent.map((s) => ({ accountId: s.accountId, amount: -s.amount }))));
    await tx.cashEntry.createMany({
      data: purchases.map((line) => ({
        day,
        type: 'PART_PURCHASE',
        accountId: line.purchaseAccountId,
        amount: -(line.unitCost * line.quantity),
        note: `Compra por fuera · ${sale.code} · ${line.description} · ${line.quantity} × ${formatCop(line.unitCost)}`,
        saleId: sale.saleId,
        source: 'SALE',
        createdById: sale.userId,
      })),
    });
    return purchases.length;
  }

  /**
   * Al anular una venta con repuestos comprados por fuera, la compra se da siempre por devuelta al proveedor: la plata vuelve HOY a la
   * cuenta de la compra (un movimiento PART_RETURN; el de la compra queda como estaba, el libro no se reescribe).
   */
  private async returnPurchases(tx: Tx, sale: { saleId: string; code: string; userId: string }): Promise<number> {
    const purchases = await tx.cashEntry.findMany({
      where: { saleId: sale.saleId, type: 'PART_PURCHASE', voidedAt: null },
      select: { accountId: true, amount: true },
    });
    if (purchases.length === 0) return 0;
    const day = today();
    await assertEditableDay(tx, await readSettings(tx), day);
    await tx.cashEntry.createMany({
      data: purchases.map((p) => ({
        day,
        type: 'PART_RETURN',
        accountId: p.accountId,
        amount: Math.abs(p.amount),
        note: `Compra devuelta al proveedor · ${sale.code} · ${formatCop(Math.abs(p.amount))}`,
        saleId: sale.saleId,
        source: 'SALE',
        createdById: sale.userId,
      })),
    });
    return purchases.reduce((sum, p) => sum + Math.abs(p.amount), 0);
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

  private async readWith(db: Pick<Tx, 'sale' | 'cashEntry'>, id: string) {
    const row = await db.sale.findUnique({ where: { id }, select: SALE_SELECT });
    if (!row) throw new NotFoundException('Venta no encontrada');
    // Lo que la venta movió entre cuentas por sus repuestos comprados por fuera (para el equipo; nunca va en el comprobante).
    const movements = await db.cashEntry.findMany({
      where: { saleId: id, type: { in: ['PART_PURCHASE', 'PART_RETURN'] } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: SALE_CASH_SELECT,
    });
    return serializeSale(row, serializeCashMovements(movements));
  }
}
