import { normalizeKey } from '../text';

export const IMPORT_COLUMN_KEYS = [
  'sku',
  'category',
  'supplier',
  'brand',
  'ref',
  'application',
  'position',
  'side',
  'locations',
  'quantity',
  'stockMin',
  'targetStock',
  'barcode',
  'costGross',
  'marginPct',
  'fiscalBook',
] as const;
export type ImportColumnKey = (typeof IMPORT_COLUMN_KEYS)[number];

export interface ImportColumn {
  key: ImportColumnKey;
  /** Header printed in the template. */
  header: string;
  required: boolean;
  /** Short help shown in the template's instructions sheet. */
  help: string;
  /** Other accepted spellings of the header (normalized comparison). */
  aliases?: readonly string[];
}

export const IMPORT_COLUMNS: readonly ImportColumn[] = [
  {
    key: 'sku',
    header: 'SKU',
    required: false,
    help: 'Solo para actualizar un producto existente (ej. AMO-000123). Vacío = el sistema lo identifica por categoría + marca + referencia, o crea uno nuevo.',
  },
  { key: 'category', header: 'CATEGORÍA', required: true, help: 'Debe existir (elige de la lista). Las categorías se crean antes, no al importar.' },
  { key: 'supplier', header: 'PROVEEDOR', required: false, help: 'Debe existir (se crea antes en Configuración › Proveedores).' },
  { key: 'brand', header: 'MARCA', required: true, help: 'Si no existe se crea.' },
  { key: 'ref', header: 'REFERENCIA', required: true, help: 'Referencia del fabricante.' },
  { key: 'application', header: 'APLICACIÓN', required: true, help: 'Vehículos a los que aplica (máx. 200 caracteres).' },
  {
    key: 'position',
    header: 'POSICIÓN',
    required: false,
    help: 'Debe estar en la lista de Posiciones (ej. Delantera, Trasera). Se administra en Configuración. También se aceptan DEL, TRAS, SUP, INF.',
    aliases: ['sup/inf'],
  },
  {
    key: 'side',
    header: 'LADO',
    required: false,
    help: 'Debe estar en la lista de Lados (IZQ, DER o IZQ/DER). Se administra en Configuración. Vacío o NA = sin lado.',
    aliases: ['der/izq'],
  },
  { key: 'locations', header: 'UBICACIÓN', required: false, help: 'Código de ubicación; varias separadas por coma (ej. M8, M9). Solo de referencia.' },
  {
    key: 'quantity',
    header: 'CANTIDAD',
    required: true,
    help: 'Unidades en stock (entero, 0 o más). En productos existentes solo se aplica si marcas "actualizar stock".',
  },
  { key: 'stockMin', header: 'STOCK MÍNIMO', required: false, help: 'Vacío = 1 (o el valor actual si el producto ya existe).' },
  {
    key: 'targetStock',
    header: 'STOCK OBJETIVO',
    required: false,
    help: 'Unidades que quieres tener. Los pedidos sugieren lo que falta para llegar a este número. Vacío = 2 (o el valor actual).',
  },
  { key: 'barcode', header: 'CÓDIGO DE BARRAS', required: false, help: 'Opcional y único.' },
  { key: 'costGross', header: 'PRECIO BRUTO', required: true, help: 'Costo del proveedor en pesos, solo números (sin puntos ni comas).' },
  {
    key: 'marginPct',
    header: 'UTILIDAD %',
    required: false,
    help: 'Utilidad PROPIA de este producto (ej. 45% o 0,45). Vacío = usa la de su categoría o la general. El descuento sale del proveedor y el IVA es general: no se escriben aquí.',
    aliases: ['%utilidad'],
  },
  {
    key: 'fiscalBook',
    header: 'LIBRO FISCAL',
    required: false,
    help: 'SI (o X) = sus ventas se escriben en el libro fiscal; NO = no. Vacío = no va al libro (en productos que ya existen, vacío no cambia lo que tengan).',
  },
];

const COLUMN_BY_KEY = new Map(IMPORT_COLUMNS.map((c) => [c.key, c]));
export const importHeader = (key: ImportColumnKey): string => COLUMN_BY_KEY.get(key)?.header ?? key;

/** Normalizes a header cell: no accents/case, no "*" and no "(notes)". */
export function normalizeHeader(value: string): string {
  return normalizeKey(value.replace(/\([^)]*\)/g, '').replace(/\*/g, ''));
}

const KEY_BY_HEADER = new Map<string, ImportColumnKey>(
  IMPORT_COLUMNS.flatMap((c) => [c.header, ...(c.aliases ?? [])].map((h) => [normalizeHeader(h), c.key] as const)),
);

/**
 * Columnas SOLO INFORMATIVAS del Excel para editar (2026-12-12): se descargan para mirar y al subir se ignoran sin avisar (el
 * sistema las calcula).
 */
export const IMPORT_INFO_HEADERS = ['PRECIO DE VENTA ACTUAL'] as const;
const INFO_KEYS = new Set<string>(IMPORT_INFO_HEADERS.map(normalizeHeader));

/** Which template column a header cell belongs to (undefined = not a template column). */
export function matchImportHeader(value: string): ImportColumnKey | undefined {
  return KEY_BY_HEADER.get(normalizeHeader(value));
}

export interface HeaderMapping {
  /** column index (1-based) -> key */
  byColumn: Map<number, ImportColumnKey>;
  missing: string[];
  ignored: string[];
  duplicated: string[];
}

/** Maps the header row to template columns and reports what is missing, repeated or unknown. */
export function mapHeaders(headers: ReadonlyArray<{ column: number; text: string }>): HeaderMapping {
  const byColumn = new Map<number, ImportColumnKey>();
  const seen = new Set<ImportColumnKey>();
  const ignored: string[] = [];
  const duplicated: string[] = [];

  for (const { column, text } of headers) {
    const key = matchImportHeader(text);
    if (!key) {
      if (!INFO_KEYS.has(normalizeHeader(text))) ignored.push(text);
    } else if (seen.has(key)) duplicated.push(importHeader(key));
    else {
      seen.add(key);
      byColumn.set(column, key);
    }
  }

  const missing = IMPORT_COLUMNS.filter((c) => c.required && !seen.has(c.key)).map((c) => c.header);
  return { byColumn, missing, ignored, duplicated };
}
