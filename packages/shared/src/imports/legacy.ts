import { normalizeKey } from '../text';
import { matchImportHeader, type ImportColumnKey } from './columns';

/**
 * The owner's current Excel is a workbook with ONE SHEET PER CATEGORY (the sheet name is the category), the headers are on row 4
 * (or near it) and the columns vary by sheet. These rules let the importer read it as it is, without retyping it into the template.
 */

/** What a column of a legacy sheet means. `net` = only the net price is given; `extra` = information that is added to the application. */
export type LegacyRole = ImportColumnKey | 'net' | 'extra' | 'ignored';

/** Sheet names that are not products (the menu of the workbook, or the template's own helper sheets). */
export const LEGACY_SKIP_SHEETS: ReadonlySet<string> = new Set(['menu', 'instrucciones', 'listas']);

/** Sheet names that differ from the category's name (compared without accents or capitals). */
const CATEGORY_BY_SHEET: ReadonlyMap<string, string> = new Map([
  ['cajas direccion', 'Cajas de dirección'],
  ['pastillas frenos', 'Pastillas de freno'],
  ['caucho barra est', 'Caucho barra estabilizadora'],
  ['guarda polvos', 'Guardapolvos'],
  ['liquido frenos', 'Líquido de frenos'],
]);

/** The category a sheet stands for (the importer then looks it up, ignoring accents and capitals). */
export function legacyCategoryName(sheetName: string): string {
  const key = normalizeKey(sheetName).replace(/\.+$/, '').trim();
  return CATEGORY_BY_SHEET.get(key) ?? sheetName.trim();
}

const POSITION_HEADERS: ReadonlySet<string> = new Set(['posicion', 'del/tras', 'sup/inf']);
const SIDE_HEADERS: ReadonlySet<string> = new Set(['lado', 'der/izq']);
const EXTRA_HEADERS: ReadonlySet<string> = new Set(['medidas', 'calidad', 'm/h']);
// Columns the system calculates or configures: they are not read (the supplier's discount and the margins live in Configuración).
const IGNORED_HEADERS: ReadonlySet<string> = new Set(['descuento', 'descuento %', 'precio + iva', 'utilidad', 'precio venta']);

const clean = (text: string): string => normalizeKey(text.replace(/\([^)]*\)/g, '').replace(/\*/g, ''));

/** The role of a header cell; undefined when it is not recognized (it could be a reference typed over the header). */
export function classifyLegacyHeader(text: string): LegacyRole | undefined {
  const n = clean(text);
  if (n === 'aplicacion') return 'application';
  if (n.startsWith('marca')) return 'brand';
  if (n === 'referencia') return 'ref';
  if (n === 'cantidad') return 'quantity';
  if (n === 'ubicacion') return 'locations';
  if (POSITION_HEADERS.has(n)) return 'position';
  if (SIDE_HEADERS.has(n)) return 'side';
  if (n === 'precio bruto') return 'costGross';
  if (n === 'precio neto') return 'net';
  if (n === '%utilidad' || n === 'utilidad %') return 'marginPct';
  if (EXTRA_HEADERS.has(n)) return 'extra';
  if (IGNORED_HEADERS.has(n)) return 'ignored';
  // Template columns that make sense in the owner's file too (SKU, supplier, barcode, minimum and target stock).
  const standard = matchImportHeader(text);
  return standard && standard !== 'category' ? standard : undefined;
}

/** A header row has brand and quantity columns. */
export const looksLikeLegacyHeader = (roles: ReadonlyArray<LegacyRole | undefined>): boolean => roles.includes('brand') && roles.includes('quantity');

/** Two percentages are the same (0.45 typed as 45 %, or with float noise). */
export const samePercent = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;

const POSITION_WORDS: ReadonlyMap<string, string> = new Map([
  ['del', 'DEL'],
  ['delantera', 'DEL'],
  ['delantero', 'DEL'],
  ['tras', 'TRAS'],
  ['trasera', 'TRAS'],
  ['trasero', 'TRAS'],
  ['sup', 'SUP'],
  ['superior', 'SUP'],
  ['inf', 'INF'],
  ['inferior', 'INF'],
]);
const SIDE_WORDS: ReadonlyMap<string, string> = new Map([
  ['izq', 'IZQ'],
  ['izquierda', 'IZQ'],
  ['izquierdo', 'IZQ'],
  ['der', 'DER'],
  ['derecha', 'DER'],
  ['derecho', 'DER'],
]);

const textOf = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');

/**
 * In the owner's sheets the position and the side are mixed: "DEL IZQ" in one cell, "TRAS" typed under the side column, "DEL " with a
 * trailing space, "IZQ-DER". This separates them. Anything ambiguous ("DEL Y TRAS") or unknown ("?") is left as it is, so the importer
 * reports it and the owner decides (nothing is guessed).
 */
export function legacyPlacement(position: unknown, side: unknown): { position: unknown; side: unknown } {
  const words = normalizeKey(`${textOf(position)} ${textOf(side)}`)
    .split(/[\s/,-]+/)
    .filter((word) => word && word !== 'y' && word !== 'na'); // "NA" = not applicable
  if (words.length === 0) return { position, side };
  const positions = new Set<string>();
  const sides = new Set<string>();
  for (const word of words) {
    const pos = POSITION_WORDS.get(word);
    const sid = SIDE_WORDS.get(word);
    if (pos) positions.add(pos);
    else if (sid) sides.add(sid);
    else return { position, side }; // a word that is neither: do not guess
  }
  if (positions.size > 1) return { position, side };
  return {
    position: positions.size === 1 ? [...positions][0] : undefined,
    side: sides.size === 2 ? 'IZQ/DER' : sides.size === 1 ? [...sides][0] : undefined,
  };
}
