import { TIME_ZONE } from '@maxi/shared';

const percent = new Intl.NumberFormat('es-CO', { style: 'percent', maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat('es-CO');
const dateTime = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: TIME_ZONE });

/** 0.45 -> "45 %". */
export const formatPct = (fraction: number): string => percent.format(fraction);

export const formatInt = (value: number): string => integer.format(value);

/** ISO (UTC) -> local Bogotá time. */
export const formatDateTime = (iso: string): string => dateTime.format(new Date(iso));

export const dash = (value: string | null | undefined): string => (value && value.length > 0 ? value : '—');
