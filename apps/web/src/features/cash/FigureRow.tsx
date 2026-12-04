import type { ReactNode } from 'react';
import { formatCop } from '@maxi/shared';

/** Una línea de la utilidad (del día o del mes): lo que suma (verde, +) o resta (rojo, −); las líneas en cero van en gris. */
export function FigureRow({ label, value, strong, minus }: { label: ReactNode; value: number; strong?: boolean; minus?: boolean }) {
  const color = value === 0 ? 'text-muted' : minus ? 'text-danger' : 'text-ok';
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <dt className={strong ? 'font-semibold' : value === 0 ? 'text-muted' : ''}>{label}</dt>
      <dd className={`tabular ${strong ? 'text-base font-bold' : `font-medium ${color}`}`}>
        {!strong && value > 0 ? (minus ? '− ' : '+ ') : ''}
        {formatCop(value)}
      </dd>
    </div>
  );
}
