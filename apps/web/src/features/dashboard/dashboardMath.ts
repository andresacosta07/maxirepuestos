/**
 * Ayudantes de la pantalla del tablero (funciones puras, con pruebas): rangos de fecha, escala del eje, etiquetas y tonos.
 * Los números del negocio NO se calculan aquí: llegan hechos de la API (packages/shared/dashboard).
 */
import { addDays, type Granularity, type SeriesPoint } from '@maxi/shared';

export type PresetId = 'month' | 'lastMonth' | 'last7' | 'last30' | 'last90' | 'year';

export const PRESETS: ReadonlyArray<{ id: PresetId; label: string }> = [
  { id: 'month', label: 'Este mes' },
  { id: 'lastMonth', label: 'Mes pasado' },
  { id: 'last7', label: 'Últimos 7 días' },
  { id: 'last30', label: 'Últimos 30 días' },
  { id: 'last90', label: 'Últimos 90 días' },
  { id: 'year', label: 'Este año' },
];

/** El rango de cada atajo, contado hasta `today` (día de Bogotá, AAAA-MM-DD). */
export function presetRange(id: PresetId, today: string): { from: string; to: string } {
  const month = today.slice(0, 7);
  switch (id) {
    case 'month':
      return { from: `${month}-01`, to: today };
    case 'lastMonth': {
      const lastDay = addDays(`${month}-01`, -1);
      return { from: `${lastDay.slice(0, 7)}-01`, to: lastDay };
    }
    case 'last7':
      return { from: addDays(today, -6), to: today };
    case 'last30':
      return { from: addDays(today, -29), to: today };
    case 'last90':
      return { from: addDays(today, -89), to: today };
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
  }
}

/** Pesos en corto para ejes y tarjetas chicas: «$ 950», «$ 25 mil», «$ 1,3 M», «$ 2,1 mil M». */
export function compactCop(value: number): string {
  const sign = value < 0 ? '-' : '';
  const n = Math.abs(value);
  const one = (x: number) => (Math.round(x * 10) / 10).toLocaleString('es-CO', { maximumFractionDigits: 1 });
  if (n < 1_000) return `${sign}$ ${Math.round(n).toLocaleString('es-CO')}`;
  if (n < 1_000_000) return `${sign}$ ${Math.round(n / 1_000).toLocaleString('es-CO')} mil`;
  if (n < 1_000_000_000) return `${sign}$ ${one(n / 1_000_000)} M`;
  return `${sign}$ ${one(n / 1_000_000_000)} mil M`;
}

/** Marcas del eje con números «redondos» (1, 2 o 5 × 10ⁿ) que cubren `max`. Sin datos: 0 y 1. */
export function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
  const ticks: number[] = [];
  for (let v = 0; v < max + step; v += step) ticks.push(v);
  return ticks;
}

const dayMonth = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthYear = new Intl.DateTimeFormat('es-CO', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const longDay = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const at = (day: string) => new Date(`${day}T12:00:00.000Z`);
/** «1 de dic» → «1 dic» (más corto para los ejes). */
const short = (day: string) => dayMonth.format(at(day)).replace(' de ', ' ').replace('.', '');

/** La etiqueta corta de una barra: «1 dic», «1–7 dic» o «dic 2026». */
export function pointLabel(point: Pick<SeriesPoint, 'from' | 'to'>, granularity: Granularity): string {
  if (granularity === 'DAY') return short(point.from);
  if (granularity === 'MONTH') return monthYear.format(at(point.from)).replace(' de ', ' ').replace('.', '');
  return point.from === point.to ? short(point.from) : `${short(point.from)} – ${short(point.to)}`;
}

/** «1 de diciembre de 2026». */
export const longDate = (day: string): string => longDay.format(at(day));

/** El rango en palabras: «1 – 28 de diciembre de 2026» o «28 de noviembre de 2026» si es un solo día. */
export function rangeLabel(from: string, to: string): string {
  if (from === to) return longDate(from);
  return `${longDate(from)} – ${longDate(to)}`;
}

export type Tone = 'ok' | 'warn' | 'danger' | 'muted';

/** El color del cambio contra el período anterior: subir es bueno en ventas y utilidad. */
export const deltaTone = (change: number | null): Tone => (change === null || Math.abs(change) < 0.005 ? 'muted' : change > 0 ? 'ok' : 'danger');

/** Qué tan urgente es pedir: agotado o menos de una semana = urgente; menos de la mitad de lo que se quiere cubrir = pronto. */
export function coverageTone(coverageDays: number | null, coverDays: number): Tone {
  if (coverageDays === null) return 'muted';
  if (coverageDays < 7) return 'danger';
  if (coverageDays < coverDays / 2) return 'warn';
  return 'ok';
}

/** Ritmo de venta en palabras: «4 por día», «3 por semana» o «1 cada 30 días». */
export function paceLabel(perDay: number): string {
  if (perDay <= 0) return '—';
  if (perDay >= 1) return `${(Math.round(perDay * 10) / 10).toLocaleString('es-CO')} por día`;
  const perWeek = perDay * 7;
  if (perWeek >= 1) return `${(Math.round(perWeek * 10) / 10).toLocaleString('es-CO')} por semana`;
  return `1 cada ${Math.round(1 / perDay)} días`;
}
