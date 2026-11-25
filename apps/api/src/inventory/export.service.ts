import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { STOCK_STATUS_LABELS, formatOrderCode, type ProductFilter } from '@maxi/shared';
import { ProductsService } from './products.service';

type Row = Record<string, string | number | boolean | null>;

const FORMULA_START = /^[=+\-@\t\r]/;

/** Spreadsheet formula injection: a text cell that starts with = + - @ must not be read as a formula. */
export function safeCell(value: string | null): string | null {
  return value !== null && FORMULA_START.test(value) ? `'${value}` : value;
}

const COLUMNS: ReadonlyArray<{ header: string; key: string; width: number; style?: 'money' | 'percent' }> = [
  { header: 'SKU', key: 'sku', width: 14 },
  { header: 'Categoría', key: 'category', width: 18 },
  { header: 'Proveedor', key: 'supplier', width: 18 },
  { header: 'Marca', key: 'brand', width: 16 },
  { header: 'Referencia', key: 'ref', width: 18 },
  { header: 'Aplicación', key: 'application', width: 40 },
  { header: 'Posición', key: 'position', width: 12 },
  { header: 'Lado', key: 'side', width: 10 },
  { header: 'Ubicaciones', key: 'locations', width: 16 },
  { header: 'Stock', key: 'stock', width: 8 },
  { header: 'Stock mínimo', key: 'stockMin', width: 13 },
  { header: 'Stock objetivo', key: 'targetStock', width: 15 },
  { header: 'Estado del stock', key: 'stockStatus', width: 26 },
  { header: 'Pedido', key: 'order', width: 30 },
  { header: 'Código de barras', key: 'barcode', width: 18 },
  { header: 'Precio bruto', key: 'costGross', width: 14, style: 'money' },
  { header: 'Precio neto', key: 'costNet', width: 14, style: 'money' },
  { header: 'Costo con IVA', key: 'costWithIva', width: 14, style: 'money' },
  { header: 'Utilidad $', key: 'profit', width: 14, style: 'money' },
  { header: 'Utilidad %', key: 'profitPct', width: 11, style: 'percent' },
  { header: 'Precio de venta', key: 'salePrice', width: 15, style: 'money' },
  { header: 'Libro fiscal', key: 'fiscalBook', width: 12 },
  { header: 'Activo', key: 'active', width: 8 },
];

const MONEY_FORMAT = '"$" #,##0';
const PERCENT_FORMAT = '0.0%';

@Injectable()
export class ExportService {
  constructor(private readonly products: ProductsService) {}

  /** Builds an .xlsx with the products of a filter (same filters as the list). */
  async productsToXlsx(filter: ProductFilter): Promise<Buffer> {
    const products = await this.products.listAll(filter);

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Inventario');
    sheet.columns = COLUMNS.map(({ header, key, width }) => ({ header, key, width }));
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];

    for (const p of products) {
      const row: Row = {
        sku: p.sku,
        category: safeCell(p.category.name),
        supplier: safeCell(p.supplier?.name ?? null),
        brand: safeCell(p.brand.name),
        ref: safeCell(p.manufacturerRef),
        application: safeCell(p.applicationText),
        position: safeCell(p.position?.name ?? null),
        side: p.side?.name ?? null,
        locations: safeCell(p.locations.map((l) => l.code).join(', ')),
        stock: p.stockOnHand,
        stockMin: p.stockMin,
        targetStock: p.targetStock,
        stockStatus: p.stockStatus === 'SHORT' ? `Faltan ${p.shortfall} para el objetivo` : STOCK_STATUS_LABELS[p.stockStatus],
        // Visible marker so a sold-out product that is already on order is not ordered twice.
        order: p.onOrder > 0 ? `🛒 Pedido realizado (llegan ${p.onOrder}: ${p.openOrders.map((o) => formatOrderCode(o.number)).join(', ')})` : '',
        barcode: safeCell(p.barcode),
        costGross: p.costGross,
        costNet: p.costNet,
        costWithIva: p.costWithIva,
        profit: p.profitAmount,
        profitPct: p.profitPct,
        salePrice: p.salePrice,
        fiscalBook: p.fiscalBook ? 'SI' : 'NO',
        active: p.isActive ? 'Sí' : 'No',
      };
      sheet.addRow(row);
    }

    COLUMNS.forEach((column, index) => {
      if (!column.style) return;
      sheet.getColumn(index + 1).numFmt = column.style === 'money' ? MONEY_FORMAT : PERCENT_FORMAT;
    });

    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
}
