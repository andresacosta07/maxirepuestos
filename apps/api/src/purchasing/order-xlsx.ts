import ExcelJS from 'exceljs';
import { ORDER_STATUS_LABELS, STOCK_STATUS_LABELS, TIME_ZONE, normalizeKey, shortfall, type OrderStatus, type StockStatus } from '@maxi/shared';
import { safeCell } from '../inventory/export.service';

export interface OrderLineView {
  sku: string;
  brand: string;
  ref: string;
  application: string;
  category: string;
  quantityOrdered: number;
  quantityReceived: number;
  unitCost: number | null;
  stockOnHand: number;
  targetStock: number;
  stockStatus: StockStatus;
}

export interface OrderView {
  code: string;
  status: OrderStatus;
  supplierName: string;
  createdAt: Date;
  notes: string | null;
  lines: OrderLineView[];
}

const DATE = new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeStyle: 'short', timeZone: TIME_ZONE });
const MONEY = '"$" #,##0';

const FILL = {
  SOLD_OUT: 'FFFDE6E8',
  LOW: 'FFFDF1D6',
  SHORT: 'FFE6EBFD',
  OK: 'FFE0F5EA',
} as const satisfies Record<StockStatus, string>;
const FONT = {
  SOLD_OUT: 'FFC4121F',
  LOW: 'FF8A5A00',
  SHORT: 'FF1134C3',
  OK: 'FF0B7A4B',
} as const satisfies Record<StockStatus, string>;
const ICON: Record<StockStatus, string> = { SOLD_OUT: '⚠', LOW: '⚠', SHORT: '↑', OK: '✓' };

function stockLabel(line: OrderLineView): string {
  if (line.stockStatus === 'SHORT') return `${ICON.SHORT} Faltan ${shortfall(line.stockOnHand, line.targetStock)} para el objetivo`;
  return `${ICON[line.stockStatus]} ${STOCK_STATUS_LABELS[line.stockStatus]}`;
}

/** What happened with this line of the order, as shown next to the stock status. */
function lineOrderLabel(line: OrderLineView, status: OrderStatus): string {
  if (status === 'CANCELLED') return '✕ Pedido cancelado';
  if (line.quantityReceived >= line.quantityOrdered) return '✔ Recibido';
  if (line.quantityReceived > 0) return `◐ Recibido parcial (${line.quantityReceived} de ${line.quantityOrdered})`;
  return '🛒 Pedido realizado';
}

/** "Pedido PED-000001" to send to the supplier. Each line also shows the product's stock status and the order status. */
export async function buildOrderXlsx(order: OrderView): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Pedido');
  sheet.columns = [
    { key: 'n', width: 5 },
    { key: 'sku', width: 14 },
    { key: 'brand', width: 16 },
    { key: 'ref', width: 20 },
    { key: 'application', width: 44 },
    { key: 'category', width: 18 },
    { key: 'quantity', width: 12 },
    { key: 'cost', width: 16 },
    { key: 'subtotal', width: 16 },
    { key: 'stock', width: 8 },
    { key: 'stockStatus', width: 30 },
    { key: 'orderStatus', width: 30 },
  ];

  sheet.mergeCells('A1:L1');
  sheet.getCell('A1').value = `Pedido ${order.code}`;
  sheet.getCell('A1').font = { bold: true, size: 16 };
  const info: Array<[string, string]> = [
    ['Proveedor', safeCell(order.supplierName) ?? ''],
    ['Fecha', DATE.format(order.createdAt)],
    ['Estado', ORDER_STATUS_LABELS[order.status]],
    ...(order.notes ? [['Notas', safeCell(order.notes) ?? ''] as [string, string]] : []),
  ];
  info.forEach(([label, value], i) => {
    sheet.getCell(`A${i + 2}`).value = label;
    sheet.getCell(`A${i + 2}`).font = { bold: true };
    sheet.mergeCells(`B${i + 2}:E${i + 2}`);
    sheet.getCell(`B${i + 2}`).value = value;
  });

  const headerRow = info.length + 3;
  const header = sheet.getRow(headerRow);
  header.values = [
    '#',
    'SKU',
    'Marca',
    'Referencia',
    'Aplicación',
    'Categoría',
    'Cantidad',
    'Costo unitario',
    'Subtotal',
    'Stock',
    'Estado del producto',
    'Estado del pedido',
  ];
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((cell) => (cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1134C3' } }));
  sheet.views = [{ state: 'frozen', ySplit: headerRow }];

  let units = 0;
  let total = 0;
  order.lines.forEach((line, index) => {
    const subtotal = line.unitCost === null ? null : line.unitCost * line.quantityOrdered;
    units += line.quantityOrdered;
    total += subtotal ?? 0;
    const row = sheet.addRow([
      index + 1,
      line.sku,
      safeCell(line.brand),
      safeCell(line.ref),
      safeCell(line.application),
      safeCell(line.category),
      line.quantityOrdered,
      line.unitCost,
      subtotal,
      line.stockOnHand,
      stockLabel(line),
      lineOrderLabel(line, order.status),
    ]);
    row.getCell(8).numFmt = MONEY;
    row.getCell(9).numFmt = MONEY;
    const status = row.getCell(11);
    status.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[line.stockStatus] } };
    status.font = { bold: true, color: { argb: FONT[line.stockStatus] } };
    row.getCell(12).font = { bold: true };
  });

  const totals = sheet.addRow(['', '', '', '', 'Total', '', units, '', total]);
  totals.font = { bold: true };
  totals.getCell(9).numFmt = MONEY;
  sheet.addRow([]);
  sheet.addRow(['', 'El costo unitario es el precio bruto registrado en el sistema (referencia, no incluye descuentos del proveedor).']).getCell(2).font = {
    italic: true,
    color: { argb: 'FF565D75' },
  };

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** pedido-PED-000001-nombre-del-proveedor.xlsx (ASCII only, safe for a header). */
export function orderFilename(code: string, supplierName: string): string {
  const slug = normalizeKey(supplierName)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return `pedido-${code}${slug ? `-${slug}` : ''}.xlsx`;
}
