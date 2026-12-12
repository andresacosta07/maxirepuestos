import { BadRequestException } from '@nestjs/common';
import { MAX_UNCOMPRESSED_BYTES, MAX_ZIP_ENTRIES, zipUncompressedSize } from './zip-size';
import ExcelJS from 'exceljs';
import {
  IMPORT_COLUMNS,
  IMPORT_INFO_HEADERS,
  LEGACY_SKIP_SHEETS,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  classifyLegacyHeader,
  legacyCategoryName,
  legacyPlacement,
  looksLikeLegacyHeader,
  mapHeaders,
  samePercent,
  type ImportColumnKey,
  type LegacyRole,
  type RawRow,
} from '@maxi/shared';
import { safeCell } from '../common/safe-cell';

export interface SheetRow {
  /** Número de fila en el Excel (en la plantilla el encabezado es la fila 1). */
  rowNumber: number;
  /** La hoja de donde salió (solo en el libro del dueño, que tiene varias hojas). */
  sheet?: string;
  cells: RawRow;
}

export interface ParsedSheet {
  rows: SheetRow[];
  ignoredColumns: string[];
  /** true cuando el archivo era el libro del dueño (una hoja por categoría) y no la plantilla. */
  legacy: boolean;
  sheets: string[];
  /** Filas vacías con fórmulas que se saltaron (solo en el libro del dueño). */
  skippedBlankRows?: number;
}

export interface RowIssue {
  rowNumber: number;
  messages: string[];
  cells: RawRow;
}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];
const SHEET_NAME = 'Productos';
const VALIDATED_ROWS = 2000;

const NOT_EXCEL = 'El archivo no es un Excel válido (.xlsx). Descarga la plantilla y usa ese formato.';

/** Convierte el valor de una celda de ExcelJS en un valor simple. Los errores de fórmula quedan como {} para que toda validación los rechace. */
function plainValue(value: ExcelJS.CellValue): unknown {
  if (value === null || value === undefined) return undefined;
  if (value instanceof Date) return value;
  // El apóstrofo que las exportaciones ponen ante = + - @ (safeCell) no es parte del dato: el Excel para editar vuelve limpio.
  if (typeof value === 'string' && /^'[=+\-@]/.test(value)) return value.slice(1);
  if (typeof value !== 'object') return value;
  if ('error' in value) return {};
  if ('result' in value) return plainValue(value.result as ExcelJS.CellValue);
  if ('richText' in value) return value.richText.map((part) => part.text).join('');
  if ('text' in value) return String(value.text);
  return {};
}

const isBlankValue = (v: unknown): boolean => v === undefined || (typeof v === 'string' && v.trim() === '');

function assertLooksLikeXlsx(buffer: unknown): asserts buffer is Buffer {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new BadRequestException('Envía el archivo Excel como cuerpo de la petición (application/octet-stream).');
  }
  if (buffer.length > MAX_IMPORT_BYTES) {
    throw new BadRequestException(`El archivo supera el máximo de ${MAX_IMPORT_BYTES / 1024 / 1024} MB.`);
  }
  if (!ZIP_MAGIC.every((byte, i) => buffer[i] === byte)) throw new BadRequestException(NOT_EXCEL);
  // Antes de abrirlo: lo que ocuparía descomprimido, leído del índice del ZIP (un archivo manipulado podría agotar la memoria).
  const unzipped = zipUncompressedSize(buffer);
  if (!unzipped) throw new BadRequestException(NOT_EXCEL);
  if (unzipped.bytes > MAX_UNCOMPRESSED_BYTES || unzipped.entries > MAX_ZIP_ENTRIES) {
    throw new BadRequestException('El archivo es demasiado grande por dentro para ser un Excel de inventario. Revisa que sea la plantilla correcta.');
  }
}

async function loadWorkbook(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  } catch {
    throw new BadRequestException(NOT_EXCEL);
  }
  return workbook;
}

export interface ReadOptions {
  /** La utilidad general (0.45): en el Excel del dueño cada fila la repite, y una utilidad igual a la general no es «propia». */
  generalMargin?: number;
}

const HEADER_SEARCH_ROWS = 10;
const stringOf = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
const isNA = (value: unknown): boolean => typeof value === 'string' && ['na', 'n/a', '-'].includes(value.trim().toLowerCase());

/** Lee la plantilla estándar (hoja de productos, encabezados en la fila 1). null si la hoja no tiene ese formato. */
function readTemplateSheet(sheet: ExcelJS.Worksheet): ParsedSheet | { error: string } {
  if (sheet.rowCount - 1 > MAX_IMPORT_ROWS) {
    throw new BadRequestException(`Máximo ${MAX_IMPORT_ROWS} filas por archivo (el archivo tiene ${sheet.rowCount - 1}). Divídelo en varios.`);
  }
  const headers: { column: number; text: string }[] = [];
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, column) => {
    const value = plainValue(cell.value);
    if (typeof value === 'string' || typeof value === 'number') headers.push({ column, text: String(value) });
  });

  const mapping = mapHeaders(headers);
  if (mapping.missing.length > 0) return { error: `Faltan columnas obligatorias en la fila 1: ${mapping.missing.join(', ')}. Usa la plantilla.` };
  if (mapping.duplicated.length > 0) throw new BadRequestException(`Columnas repetidas: ${mapping.duplicated.join(', ')}.`);

  const rows: SheetRow[] = [];
  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
    const row = sheet.getRow(rowNumber);
    const cells: RawRow = {};
    for (const [column, key] of mapping.byColumn) cells[key] = plainValue(row.getCell(column).value);
    if (Object.values(cells).every(isBlankValue)) continue;
    rows.push({ rowNumber, cells });
  }
  return { rows, ignoredColumns: mapping.ignored, legacy: false, sheets: [sheet.name] };
}

/**
 * Lee el Excel actual del dueño tal cual: una hoja por categoría (el nombre de la hoja es la categoría), los encabezados en la
 * fila 4 o cerca, y columnas que cambian según la hoja. Solo precio neto, sin referencia, una referencia escrita sobre su
 * encabezado…: todo eso se resuelve aquí.
 */
function readLegacyWorkbook(workbook: ExcelJS.Workbook, options: ReadOptions): ParsedSheet | null {
  const rows: SheetRow[] = [];
  const ignored = new Set<string>();
  const sheets: string[] = [];
  let skippedBlank = 0;

  for (const sheet of workbook.worksheets) {
    if (LEGACY_SKIP_SHEETS.has(sheet.name.trim().toLowerCase())) continue;

    // La fila de encabezados: la primera (cerca del inicio) que tiene columnas de marca y cantidad.
    let headerRow = 0;
    for (let r = 1; r <= Math.min(HEADER_SEARCH_ROWS, sheet.rowCount) && headerRow === 0; r++) {
      const roles: Array<LegacyRole | undefined> = [];
      sheet.getRow(r).eachCell({ includeEmpty: false }, (cell) => roles.push(classifyLegacyHeader(stringOf(plainValue(cell.value)))));
      if (looksLikeLegacyHeader(roles)) headerRow = r;
    }
    if (headerRow === 0) continue;

    const byColumn = new Map<number, LegacyRole>();
    const extraLabels = new Map<number, string>();
    const headerCells: Array<{ column: number; text: string; role: LegacyRole | undefined }> = [];
    sheet.getRow(headerRow).eachCell({ includeEmpty: false }, (cell, column) => {
      const text = stringOf(plainValue(cell.value));
      headerCells.push({ column, text, role: classifyLegacyHeader(text) });
    });
    const firstColumn = Math.min(...headerCells.map((h) => h.column));
    const brandColumn = headerCells.find((h) => h.role === 'brand')?.column ?? 0;
    const quantityColumn = headerCells.find((h) => h.role === 'quantity')?.column ?? 0;
    const hasRef = headerCells.some((h) => h.role === 'ref');
    const taken = new Set<LegacyRole>();

    for (const { column, text, role } of headerCells) {
      let assigned: LegacyRole | undefined = role;
      // La primera columna siempre es la aplicación (su encabezado puede ser «APLICACIÓN» o el nombre de la categoría).
      if (column === firstColumn && !headerCells.some((h) => h.role === 'application')) assigned = 'application';
      // No reconocida, entre marca y cantidad, y sin encabezado «REFERENCIA»: es una referencia escrita sobre su encabezado.
      else if (assigned === undefined && !hasRef && !taken.has('ref') && column > brandColumn && column < quantityColumn) assigned = 'ref';
      if (assigned === undefined || assigned === 'ignored') {
        if (text.trim()) ignored.add(text.trim());
        continue;
      }
      if (assigned !== 'extra' && taken.has(assigned)) continue; // a repeated header: the first one wins
      taken.add(assigned);
      byColumn.set(column, assigned);
      if (assigned === 'extra') extraLabels.set(column, text.trim().toUpperCase());
    }

    sheets.push(sheet.name.trim());
    const category = legacyCategoryName(sheet.name);
    for (let rowNumber = headerRow + 1; rowNumber <= sheet.rowCount; rowNumber++) {
      const row = sheet.getRow(rowNumber);
      const values = new Map<LegacyRole, unknown>();
      const extras: string[] = [];
      for (const [column, role] of byColumn) {
        const value = plainValue(row.getCell(column).value);
        if (role === 'extra') {
          if (!isBlankValue(value) && !isNA(value)) extras.push(`${extraLabels.get(column) ?? ''} ${stringOf(value)}`.trim());
        } else values.set(role, value);
      }
      // Las hojas del dueño tienen muchas filas vacías con fórmulas (cantidad y precio en 0): sin aplicación, marca ni referencia no hay nada que importar.
      if (['application', 'brand', 'ref'].every((role) => isBlankValue(values.get(role as LegacyRole)))) {
        if (values.size > 0 && [...values.values()].some((v) => !isBlankValue(v))) skippedBlank += 1;
        continue;
      }
      const placement = legacyPlacement(
        isNA(values.get('position')) ? undefined : values.get('position'),
        isNA(values.get('side')) ? undefined : values.get('side'),
      );

      const application = stringOf(values.get('application')).trim();
      const brandValue = values.get('brand');
      const margin = values.get('marginPct');
      const cells: RawRow = {
        category,
        // Una fila sin stock escrito no tiene stock.
        quantity: isBlankValue(values.get('quantity')) ? 0 : values.get('quantity'),
        brand: brandValue,
        // Hojas sin columna de referencia (grasa, líquido de frenos): la aplicación identifica el producto.
        ref: isBlankValue(values.get('ref')) ? application.slice(0, 60) || undefined : values.get('ref'),
        application: [application, ...extras].filter(Boolean).join(' · ') || undefined,
        locations: values.get('locations'),
        position: placement.position,
        side: placement.side,
        // Hojas con solo el precio neto: ese es el costo (el descuento del proveedor se pone en Configuración).
        costGross: isBlankValue(values.get('costGross')) ? values.get('net') : values.get('costGross'),
        // Un 45 % en cada fila es solo la utilidad general: esos productos deben SEGUIR la configuración, no tener utilidad propia.
        marginPct: typeof margin === 'number' && options.generalMargin !== undefined && samePercent(margin, options.generalMargin) ? undefined : margin,
        sku: values.get('sku'),
        supplier: values.get('supplier'),
        stockMin: values.get('stockMin'),
        targetStock: values.get('targetStock'),
        fiscalBook: values.get('fiscalBook'),
        barcode: values.get('barcode'),
      };
      rows.push({ rowNumber, sheet: sheet.name.trim(), cells });
      if (rows.length > MAX_IMPORT_ROWS) {
        throw new BadRequestException(`Máximo ${MAX_IMPORT_ROWS} filas por archivo. Divídelo en varios.`);
      }
    }
  }
  return sheets.length === 0 ? null : { rows, ignoredColumns: [...ignored], legacy: true, sheets, skippedBlankRows: skippedBlank };
}

/** Lee los productos. Nunca se ejecutan macros: el archivo solo se lee como datos. Acepta la plantilla estándar o el libro propio del dueño. */
export async function readImportFile(buffer: unknown, options: ReadOptions = {}): Promise<ParsedSheet> {
  assertLooksLikeXlsx(buffer);
  const workbook = await loadWorkbook(buffer);
  const sheet = workbook.getWorksheet(SHEET_NAME) ?? workbook.worksheets[0];
  if (!sheet) throw new BadRequestException('El archivo no tiene hojas.');

  const template = readTemplateSheet(sheet);
  if (!('error' in template)) return template;
  const legacy = readLegacyWorkbook(workbook, options);
  if (legacy) return legacy;
  throw new BadRequestException(template.error);
}
// ---------- Plantilla ----------

const TEXT_COLUMNS: ReadonlySet<ImportColumnKey> = new Set(['sku', 'ref', 'barcode', 'position', 'locations']);
const PERCENT_COLUMNS: ReadonlySet<ImportColumnKey> = new Set(['marginPct']);
const MONEY_COLUMNS: ReadonlySet<ImportColumnKey> = new Set(['costGross']);

export interface TemplateLists {
  categories: string[];
  positions: string[];
  sides: string[];
}

/** Una fila del Excel para editar: el valor de cada columna de la plantilla y el precio de venta actual (solo informativo). */
export type EditRow = Partial<Record<ImportColumnKey, string | number | null>> & { salePrice: number };

/**
 * La plantilla estándar: hoja de productos con listas desplegables, instrucciones y las listas de valores válidos. Con `rows` es
 * el Excel PARA EDITAR (2026-12-12): la misma plantilla llena con los productos que hay, más una columna informativa.
 */
export async function buildTemplate(templateLists: TemplateLists, rows?: readonly EditRow[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const products = workbook.addWorksheet(SHEET_NAME);
  const guide = workbook.addWorksheet('Instrucciones');
  const lists = workbook.addWorksheet('Listas');

  products.columns = IMPORT_COLUMNS.map((c) => ({ header: c.required ? `${c.header} *` : c.header, key: c.key, width: Math.max(14, c.header.length + 6) }));
  products.getColumn('application').width = 42;
  products.views = [{ state: 'frozen', ySplit: 1 }];
  if (rows) writeEditRows(products, rows);
  IMPORT_COLUMNS.forEach((c, index) => {
    const column = products.getColumn(index + 1);
    if (TEXT_COLUMNS.has(c.key)) column.numFmt = '@';
    else if (PERCENT_COLUMNS.has(c.key)) column.numFmt = '0.##%';
    else if (MONEY_COLUMNS.has(c.key)) column.numFmt = '0';
    const header = products.getCell(1, index + 1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.required ? 'FFF8323F' : 'FF1134C3' } };
  });

  const writeList = (column: number, title: string, names: string[]) => {
    lists.getCell(1, column).value = title;
    lists.getCell(1, column).font = { bold: true };
    names.forEach((name, i) => (lists.getCell(i + 2, column).value = name));
    lists.getColumn(column).width = 26;
  };
  writeList(1, 'Categorías válidas', templateLists.categories);
  writeList(2, 'Posiciones válidas', templateLists.positions);
  writeList(3, 'Lados válidos', templateLists.sides);

  const columnLetter = (key: ImportColumnKey) => products.getColumn(key).letter;
  const validate = (key: ImportColumnKey, formula: string) => {
    for (let r = 2; r <= VALIDATED_ROWS; r++) {
      products.getCell(`${columnLetter(key)}${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [formula],
        showErrorMessage: true,
        errorTitle: 'Valor no válido',
        error: 'Elige un valor de la lista.',
      };
    }
  };
  const validateList = (key: ImportColumnKey, letter: string, names: string[]) => {
    if (names.length > 0) validate(key, `Listas!$${letter}$2:$${letter}$${names.length + 1}`);
  };
  validateList('category', 'A', templateLists.categories);
  validateList('position', 'B', templateLists.positions);
  validateList('side', 'C', templateLists.sides);

  guide.getColumn(1).width = 22;
  guide.getColumn(2).width = 14;
  guide.getColumn(3).width = 110;
  if (rows) {
    guide.addRow(['Cómo editar los productos']).font = { bold: true, size: 14 };
    guide.addRow(['• Cambia solo lo que quieras (por ejemplo el PRECIO BRUTO) y sube el archivo en Inventario › Importar desde Excel.']);
    guide.addRow(['• El SKU identifica cada producto: no lo cambies. Puedes borrar las filas que no vas a tocar.']);
    guide.addRow(['• Antes de guardar verás qué cambia en cada producto. Las filas sin cambios no se tocan.']);
    guide.addRow(['• La CATEGORÍA no se cambia desde aquí (se cambia en Editar, porque da un SKU nuevo).']);
    guide.addRow(['• CANTIDAD es el stock actual: solo se aplica si al confirmar marcas "actualizar stock".']);
    guide.addRow([
      '• Cambiar el PRECIO BRUTO corrige el costo de las unidades que ya están en stock. Si el proveedor subió para lo próximo que compres, escribe el precio nuevo al RECIBIR el pedido.',
    ]);
    guide.addRow(['• PRECIO DE VENTA ACTUAL es solo informativo (el sistema lo calcula).']);
    guide.addRow([]);
  }
  guide.addRow(['Cómo llenar la plantilla']).font = { bold: true, size: 14 };
  guide.addRow(['• Llena la hoja "Productos" desde la fila 2. No cambies los títulos de la fila 1 (el orden sí puede cambiar).']);
  guide.addRow(['• Las columnas con * (rojas) son obligatorias. Las filas con errores NO se importan: recibirás un Excel con el motivo de cada una.']);
  guide.addRow(['• Dinero: solo números, sin puntos, comas ni $ (ej. 300000). Porcentajes: 45% o 0,45.']);
  guide.addRow([
    '• Precio de venta = PRECIO BRUTO − descuento del proveedor + IVA general + utilidad (de la categoría o la general), redondeado. El descuento, el IVA y el redondeo se configuran en el sistema, no en este archivo.',
  ]);
  guide.addRow(['• UTILIDAD % es opcional: solo escríbela si este producto debe tener una utilidad PROPIA. Vacía = usa la de su categoría o la general.']);
  guide.addRow(['• Si el producto ya existe (mismo SKU, o misma categoría + marca + referencia) se actualiza; si no, se crea. Nunca se duplica.']);
  guide.addRow(['• El stock de productos existentes no se toca, salvo que marques "actualizar stock" al confirmar.']);
  guide.addRow([]);
  const head = guide.addRow(['Columna', 'Obligatoria', 'Ayuda']);
  head.font = { bold: true };
  for (const c of IMPORT_COLUMNS) guide.addRow([c.header, c.required ? 'Sí' : 'No', c.help]);

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** Llena la hoja con los productos y agrega la columna informativa del precio de venta. */
function writeEditRows(sheet: ExcelJS.Worksheet, rows: readonly EditRow[]): void {
  const infoColumn = IMPORT_COLUMNS.length + 1;
  const info = sheet.getCell(1, infoColumn);
  info.value = `${IMPORT_INFO_HEADERS[0]} (informativo)`;
  info.font = { bold: true, color: { argb: 'FF555555' } };
  info.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };
  sheet.getColumn(infoColumn).width = 28;
  sheet.getColumn(infoColumn).numFmt = '"$" #,##0';
  rows.forEach((row, index) => {
    const line = sheet.getRow(index + 2);
    IMPORT_COLUMNS.forEach((column, i) => {
      const value = row[column.key];
      if (value !== undefined && value !== null && value !== '') line.getCell(i + 1).value = typeof value === 'string' ? safeCell(value) : value;
    });
    line.getCell(infoColumn).value = row.salePrice;
  });
}

// ---------- Reporte de errores ----------

const cellForReport = (value: unknown): string | number | boolean | null => {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  return typeof value === 'string' ? safeCell(value) : '(valor no válido)';
};

/** Las filas que no se importaron, con el motivo, listas para corregir y volver a subir. */
export async function buildErrorReport(issues: RowIssue[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Errores');
  sheet.columns = [
    { header: 'Fila', key: 'row', width: 8 },
    { header: 'Errores', key: 'errors', width: 70 },
    ...IMPORT_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: Math.max(14, c.header.length + 4) })),
  ];
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  for (const issue of issues) {
    const row: Record<string, string | number | boolean | null> = { row: issue.rowNumber, errors: issue.messages.join(' | ') };
    for (const c of IMPORT_COLUMNS) row[c.key] = cellForReport(issue.cells[c.key]);
    sheet.addRow(row);
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
