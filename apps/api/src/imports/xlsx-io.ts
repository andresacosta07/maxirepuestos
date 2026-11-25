import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import {
  IMPORT_COLUMNS,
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
import { safeCell } from '../inventory/export.service';

export interface SheetRow {
  /** Row number in the Excel file (the header is row 1 in the template). */
  rowNumber: number;
  /** The sheet it came from (only in the owner's multi-sheet workbook). */
  sheet?: string;
  cells: RawRow;
}

export interface ParsedSheet {
  rows: SheetRow[];
  ignoredColumns: string[];
  /** True when the file was the owner's workbook (one sheet per category) and not the template. */
  legacy: boolean;
  sheets: string[];
  /** Empty rows with formulas that were skipped (only in the owner's workbook). */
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

/** Reduces an ExcelJS cell value to a plain value. Formula errors become {} so every validator rejects them. */
function plainValue(value: ExcelJS.CellValue): unknown {
  if (value === null || value === undefined) return undefined;
  if (value instanceof Date) return value;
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
  /** The general margin (0.45): in the owner's Excel every row repeats it, and a margin equal to the general one is not "own". */
  generalMargin?: number;
}

const HEADER_SEARCH_ROWS = 10;
const stringOf = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
const isNA = (value: unknown): boolean => typeof value === 'string' && ['na', 'n/a', '-'].includes(value.trim().toLowerCase());

/** Reads the standard template (the products sheet, headers on row 1). Null when the sheet is not in that format. */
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
 * Reads the owner's current Excel as it is: one sheet per category (the sheet name is the category), the headers on row 4 or near,
 * and columns that vary by sheet. Only the net price, no reference, a reference typed over its header… are all handled here.
 */
function readLegacyWorkbook(workbook: ExcelJS.Workbook, options: ReadOptions): ParsedSheet | null {
  const rows: SheetRow[] = [];
  const ignored = new Set<string>();
  const sheets: string[] = [];
  let skippedBlank = 0;

  for (const sheet of workbook.worksheets) {
    if (LEGACY_SKIP_SHEETS.has(sheet.name.trim().toLowerCase())) continue;

    // The header row: the first one (near the top) that has brand and quantity columns.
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
      // The first column is always the application (its header can be "APLICACIÓN" or the category's own name).
      if (column === firstColumn && !headerCells.some((h) => h.role === 'application')) assigned = 'application';
      // Not recognized, between brand and quantity, and no "REFERENCIA" header: a reference typed over its header.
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
      // The owner's sheets keep many empty rows with formulas (quantity and price in 0): with no application, brand or reference there is nothing to import.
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
        // A row with no stock written has none.
        quantity: isBlankValue(values.get('quantity')) ? 0 : values.get('quantity'),
        brand: brandValue,
        // Sheets without a reference column (grease, brake fluid): the application identifies the product.
        ref: isBlankValue(values.get('ref')) ? application.slice(0, 60) || undefined : values.get('ref'),
        application: [application, ...extras].filter(Boolean).join(' · ') || undefined,
        locations: values.get('locations'),
        position: placement.position,
        side: placement.side,
        // Sheets with only the net price: it is the cost (the supplier's discount is set in Configuración).
        costGross: isBlankValue(values.get('costGross')) ? values.get('net') : values.get('costGross'),
        // 45 % in every row is just the general margin: those products must FOLLOW the configuration, not have an own margin.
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

/** Reads the products. Macros are never executed: the file is only read as data. Accepts the standard template or the owner's own workbook. */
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
// ---------- Template ----------

const TEXT_COLUMNS: ReadonlySet<ImportColumnKey> = new Set(['sku', 'ref', 'barcode', 'position', 'locations']);
const PERCENT_COLUMNS: ReadonlySet<ImportColumnKey> = new Set(['marginPct']);
const MONEY_COLUMNS: ReadonlySet<ImportColumnKey> = new Set(['costGross']);

export interface TemplateLists {
  categories: string[];
  positions: string[];
  sides: string[];
}

/** The standard template: products sheet with dropdowns, instructions, and the lists of valid values. */
export async function buildTemplate(templateLists: TemplateLists): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const products = workbook.addWorksheet(SHEET_NAME);
  const guide = workbook.addWorksheet('Instrucciones');
  const lists = workbook.addWorksheet('Listas');

  products.columns = IMPORT_COLUMNS.map((c) => ({ header: c.required ? `${c.header} *` : c.header, key: c.key, width: Math.max(14, c.header.length + 6) }));
  products.getColumn('application').width = 42;
  products.views = [{ state: 'frozen', ySplit: 1 }];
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

// ---------- Error report ----------

const cellForReport = (value: unknown): string | number | boolean | null => {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  return typeof value === 'string' ? safeCell(value) : '(valor no válido)';
};

/** The rows that were not imported, with the reason, ready to fix and upload again. */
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
