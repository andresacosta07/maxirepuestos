import { formatCop } from '../format';
import { normalizeKey } from '../text';
import { samePercent } from './legacy';

/**
 * Lo que una fila del Excel puede cambiar de un producto que ya existe (2026-12-12, decisión del usuario: descargar el inventario,
 * editarlo en Excel y volver a subirlo). La categoría (cambiarla da un SKU nuevo), el stock y el estado NO están aquí.
 */
export interface EditableSnapshot {
  supplier: string | null;
  brand: string;
  ref: string;
  application: string;
  position: string | null;
  side: string | null;
  /** Códigos de ubicación. */
  locations: readonly string[];
  stockMin: number;
  targetStock: number;
  barcode: string | null;
  costGross: number | null;
  /** Utilidad propia; null = sigue la de su categoría o la general. */
  marginPct: number | null;
  fiscalBook: boolean;
}
export type EditableField = keyof EditableSnapshot;

export const EDITABLE_FIELD_LABELS: Record<EditableField, string> = {
  supplier: 'Proveedor',
  brand: 'Marca',
  ref: 'Referencia',
  application: 'Aplicación',
  position: 'Posición',
  side: 'Lado',
  locations: 'Ubicaciones',
  stockMin: 'Stock mínimo',
  targetStock: 'Stock objetivo',
  barcode: 'Código de barras',
  costGross: 'Precio bruto',
  marginPct: 'Utilidad propia',
  fiscalBook: 'Libro fiscal',
};

export interface FieldChange {
  field: EditableField;
  label: string;
  before: string;
  after: string;
}

const FIELDS = Object.keys(EDITABLE_FIELD_LABELS) as EditableField[];
/** Nombres de listas (proveedor, marca, posición, lado): mayúsculas y tildes no cuentan. */
const NAME_FIELDS: ReadonlySet<EditableField> = new Set(['supplier', 'brand', 'position', 'side']);

const keyOfList = (codes: readonly string[]): string => [...codes.map(normalizeKey)].sort().join(',');

function same(field: EditableField, a: EditableSnapshot[EditableField], b: EditableSnapshot[EditableField]): boolean {
  if (field === 'locations') return keyOfList(a as readonly string[]) === keyOfList(b as readonly string[]);
  if (field === 'marginPct') return a === null || b === null ? a === b : samePercent(a as number, b as number);
  if (NAME_FIELDS.has(field)) return normalizeKey(String(a ?? '')) === normalizeKey(String(b ?? ''));
  return a === b;
}

/** Cómo se ve un valor en la vista previa. */
export function formatEditable(field: EditableField, value: EditableSnapshot[EditableField]): string {
  if (value === null || value === undefined) return field === 'marginPct' ? 'La de la configuración' : '—';
  if (field === 'costGross') return formatCop(value as number);
  if (field === 'marginPct') return `${Math.round((value as number) * 1000) / 10} %`;
  if (field === 'fiscalBook') return value ? 'Sí' : 'No';
  if (field === 'locations') return (value as readonly string[]).join(', ') || '—';
  return String(value);
}

/**
 * Los campos que cambian: `after` trae solo lo que la fila escribe (un campo ausente = no se toca). Una fila igual a lo que ya
 * hay no cambia nada y no se guarda.
 */
export function productChanges(before: EditableSnapshot, after: Partial<EditableSnapshot>): FieldChange[] {
  return FIELDS.flatMap((field) => {
    if (!(field in after)) return [];
    const next = after[field] as EditableSnapshot[EditableField];
    if (same(field, before[field], next)) return [];
    return [{ field, label: EDITABLE_FIELD_LABELS[field], before: formatEditable(field, before[field]), after: formatEditable(field, next) }];
  });
}
