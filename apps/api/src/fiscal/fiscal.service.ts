import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { bogotaDay, buildFiscalBook, monthFirstDay, monthLastDay, type FiscalAmount, type FiscalBook } from '@maxi/shared';
import { endOfDay, startOfDay } from '../cash/cash-ledger';
import { safeCell } from '../inventory/export.service';
import { PrismaService } from '../prisma/prisma.service';

const MONTHS = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const MONEY = '"$" #,##0;-"$" #,##0';

/**
 * The libro fiscal, built automatically from what already happened (nothing is typed twice):
 *  - Income: the sale price (VAT and profit included) of the products that were marked for the book WHEN they were sold, by day,
 *    without voided sales.
 *  - Purchases: the supplier invoices of goods (Cuentas por pagar), on the day each invoice was generated, for its value; voided
 *    invoices do not count.
 */
@Injectable()
export class FiscalService {
  constructor(private readonly prisma: PrismaService) {}

  async book(month: string): Promise<FiscalBook> {
    const first = monthFirstDay(month);
    const last = monthLastDay(month);

    const lines = await this.prisma.saleLine.findMany({
      where: { type: 'PRODUCT', fiscalBook: true, sale: { status: { not: 'VOID' }, createdAt: { gte: startOfDay(first), lte: endOfDay(last) } } },
      select: { lineTotal: true, sale: { select: { createdAt: true } } },
    });
    const incomes: FiscalAmount[] = lines.map((l) => ({ day: bogotaDay(l.sale.createdAt), amount: l.lineTotal }));

    // Purchases: every supplier invoice of goods on the day it was GENERATED (not when it is paid), for its value (the real one once
    // it was settled). Voided invoices do not count.
    // The date printed on the invoice when it was typed; otherwise the day the bill was made.
    const bills = await this.prisma.payable.findMany({
      where: {
        kind: 'SUPPLIER_INVOICE',
        status: { not: 'VOID' },
        OR: [{ invoiceDate: { gte: first, lte: last } }, { invoiceDate: null, createdAt: { gte: startOfDay(first), lte: endOfDay(last) } }],
      },
      select: { amount: true, createdAt: true, invoiceDate: true, supplier: { select: { name: true } } },
    });
    const purchases: FiscalAmount[] = bills.map((b) => ({
      day: b.invoiceDate ?? bogotaDay(b.createdAt),
      amount: b.amount,
      detail: b.supplier?.name || undefined,
    }));

    return buildFiscalBook(month, incomes, purchases);
  }

  /** The same book as an Excel sheet, laid out like the owner's (title, day rows, totals). */
  async xlsx(month: string): Promise<Buffer> {
    const book = await this.book(month);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Libro fiscal');
    sheet.columns = [
      { key: 'day', width: 8 },
      { key: 'incomeDetail', width: 24 },
      { key: 'income', width: 18 },
      { key: 'purchases', width: 18 },
      { key: 'purchaseDetail', width: 40 },
      { key: 'balance', width: 18 },
    ];
    const [year, index] = month.split('-').map(Number);
    sheet.mergeCells('A1:F1');
    const title = sheet.getCell('A1');
    title.value = `LIBRO FISCAL · ${MONTHS[(index ?? 1) - 1]} ${year}`;
    title.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
    title.alignment = { horizontal: 'center' };
    title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1134C3' } };

    const header = sheet.addRow(['DÍA', 'DETALLE INGRESO', 'INGRESO DIARIO', 'COMPRAS', 'DETALLE COMPRAS', 'SALDO']);
    header.font = { bold: true, color: { argb: 'FF3B4256' } };
    header.eachCell((cell) => (cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EBF3' } }));

    for (const r of book.rows) {
      sheet.addRow([r.dayOfMonth, r.incomeDetail, r.income, r.purchases, safeCell(r.purchaseDetail), r.balance]);
    }
    const totals = sheet.addRow(['', 'TOTALES', book.totals.income, book.totals.purchases, 'SALDO', book.totals.balance]);
    totals.font = { bold: true };
    for (const column of ['C', 'D', 'F']) sheet.getColumn(column).numFmt = MONEY;
    sheet.views = [{ state: 'frozen', ySplit: 2 }];
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
}
