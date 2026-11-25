import { z } from 'zod';
import { normalizeKey } from '../text';
import { IMPORT_COLUMN_KEYS, importHeader, type ImportColumnKey } from './columns';

export type RawRow = Partial<Record<ImportColumnKey, unknown>>;

export interface ImportRow {
  sku?: string;
  category: string;
  supplier?: string;
  brand: string;
  ref: string;
  application: string;
  /** Name as written; the importer matches it with the Posiciones list. */
  position?: string;
  /** Name as written; the importer matches it with the Lados list. */
  side?: string;
  locations: string[];
  quantity: number;
  stockMin?: number;
  targetStock?: number;
  barcode?: string;
  costGross: number;
  /** The product's own margin (blank = it follows its category / the general margin). */
  marginPct?: number;
  /** Goes to the libro fiscal (blank = not given: new products do not go; existing ones keep theirs). */
  fiscalBook?: boolean;
}

const isBlank = (v: unknown): boolean => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/** Text cells: numbers become text (a reference like 72311 is text); dates, booleans, etc. are rejected. */
const text = (max: number) =>
  z.preprocess(
    (v) => (isBlank(v) ? undefined : typeof v === 'number' ? String(v) : v),
    z.string('Valor no válido').trim().max(max, `Máximo ${max} caracteres`).optional(),
  );

const wholeNumber = (max: number) =>
  z.preprocess((v) => {
    if (isBlank(v)) return undefined;
    if (typeof v === 'string' && /^\d+$/.test(v.trim())) return Number(v.trim());
    return v;
  }, z.number('Debe ser un número entero, sin puntos ni comas').int('Debe ser un número entero').min(0, 'No puede ser negativo').max(max, 'Valor demasiado grande').optional());

/** Pesos: only plain digits as text ("300.000" would be ambiguous); numbers are rounded to whole pesos. */
const pesos = z.preprocess((v) => {
  if (isBlank(v)) return undefined;
  if (typeof v === 'string') return /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  return typeof v === 'number' ? Math.round(v) : v;
}, z.number('Escribe solo números, sin puntos, comas ni símbolos').min(0, 'No puede ser negativo').max(2_000_000_000, 'Valor demasiado grande').optional());

/** Percent as a fraction: 0.45, "0,45" or "45%". */
const fraction = (max: number) =>
  z.preprocess((v) => {
    if (isBlank(v)) return undefined;
    if (typeof v !== 'string') return v;
    const s = v.trim().replace(',', '.');
    if (/^\d+(\.\d+)?%$/.test(s)) return Number(s.slice(0, -1)) / 100;
    return /^\d+(\.\d+)?$/.test(s) ? Number(s) : v;
  }, z.number('Escribe un porcentaje como 45% o 0,45').min(0, 'No puede ser negativo').max(max, 'Muy alto: escribe el porcentaje como 45% o 0,45').optional());

const locations = z.preprocess(
  (v) => {
    if (isBlank(v)) return [];
    if (typeof v === 'number') return [String(v)];
    if (typeof v !== 'string') return v;
    return v
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean);
  },
  z
    .array(z.string().max(30, 'Cada ubicación: máximo 30 caracteres'), 'Valor no válido')
    .max(10, 'Máximo 10 ubicaciones')
    .refine((list) => new Set(list.map(normalizeKey)).size === list.length, 'Hay ubicaciones repetidas'),
);

const YES = new Set(['si', 's', 'x', '1', 'true', 'verdadero']);
const NO = new Set(['no', 'n', '0', 'false', 'falso']);

/** A yes/no cell: SI / SÍ / X / 1 = yes; NO / 0 = no; blank = not given. */
const yesNo = z.preprocess((v) => {
  if (isBlank(v)) return undefined;
  if (typeof v === 'boolean') return v;
  const key = normalizeKey(String(v));
  return YES.has(key) ? true : NO.has(key) ? false : v;
}, z.boolean('Escribe SI o NO').optional());

const required = (schema: z.ZodType<string | undefined>) => schema.refine((v) => v !== undefined, 'Es obligatorio');

const rowShape = z.object({
  sku: text(20).refine((v) => v === undefined || /^[A-Za-z]{2,5}-\d{6}$/.test(v), 'Formato esperado: AMO-000123'),
  category: required(text(80)),
  supplier: text(80),
  brand: required(text(80)),
  ref: required(text(60)),
  application: required(text(200)),
  position: text(40),
  side: text(40),
  locations,
  quantity: wholeNumber(1_000_000).refine((v) => v !== undefined, 'Es obligatorio'),
  stockMin: wholeNumber(1_000_000),
  targetStock: wholeNumber(1_000_000),
  barcode: text(64),
  costGross: pesos.refine((v) => v !== undefined, 'Es obligatorio'),
  marginPct: fraction(10),
  fiscalBook: yesNo,
});

/** Old abbreviations people used in the Excel, mapped to the names of the lists ("" = no value). */
const LIST_ALIASES: Record<string, string> = {
  del: 'delantera',
  tras: 'trasera',
  sup: 'superior',
  inf: 'inferior',
  na: '',
  'n/a': '',
  ambos: 'izq/der',
  'der/izq': 'izq/der',
};

/** The key to look a typed position/side up in its list (accents/case ignored, known abbreviations expanded; "" = none). */
export function listKey(value: string): string {
  const key = normalizeKey(value);
  return key in LIST_ALIASES ? (LIST_ALIASES[key] as string) : key;
}

export type ParsedRow = { ok: true; value: ImportRow } | { ok: false; errors: string[] };

/** Validates one raw row (cells by column key). Returns every problem found, with the column name. */
export function parseImportRow(raw: RawRow): ParsedRow {
  const input = Object.fromEntries(IMPORT_COLUMN_KEYS.map((key) => [key, raw[key]]));
  const result = rowShape.safeParse(input);

  if (!result.success) {
    const errors = result.error.issues.map((issue) => {
      const key = issue.path[0];
      const label = typeof key === 'string' && (IMPORT_COLUMN_KEYS as readonly string[]).includes(key) ? importHeader(key as ImportColumnKey) : 'Fila';
      return `${label}: ${issue.message}`;
    });
    return { ok: false, errors: [...new Set(errors)] };
  }

  const d = result.data;
  if (d.stockMin !== undefined && d.targetStock !== undefined && d.targetStock < d.stockMin) {
    return { ok: false, errors: [`${importHeader('targetStock')}: no puede ser menor que el stock mínimo`] };
  }

  return {
    ok: true,
    value: {
      ...(d.sku && { sku: d.sku.toUpperCase() }),
      category: d.category as string,
      ...(d.supplier && { supplier: d.supplier }),
      brand: d.brand as string,
      ref: d.ref as string,
      application: d.application as string,
      ...(d.position && { position: d.position }),
      ...(d.side && { side: d.side }),
      locations: d.locations,
      quantity: d.quantity as number,
      ...(d.stockMin !== undefined && { stockMin: d.stockMin }),
      ...(d.targetStock !== undefined && { targetStock: d.targetStock }),
      ...(d.barcode && { barcode: d.barcode }),
      costGross: d.costGross as number,
      ...(d.marginPct !== undefined && { marginPct: d.marginPct }),
      ...(d.fiscalBook !== undefined && { fiscalBook: d.fiscalBook }),
    },
  };
}
