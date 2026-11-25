import { ChevronIcon } from './Icons';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** "2026-11" → "Noviembre 2026". */
export function monthLabel(month: string): string {
  const [year, index] = month.split('-').map(Number);
  return `${MONTHS[(index ?? 1) - 1] ?? ''} ${year ?? ''}`;
}

/** Moves a "YYYY-MM" key by some months. */
export function shiftMonth(month: string, delta: number): string {
  const [year = 2000, index = 1] = month.split('-').map(Number);
  const total = year * 12 + (index - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

interface Props {
  id?: string;
  value: string;
  onChange: (month: string) => void;
  /** Months outside [min, max] cannot be reached. */
  min?: string;
  max?: string;
  /** Shows a small "este mes" link to come back to it. */
  current?: string;
}

/** A month chooser that matches the app: ‹ Noviembre 2026 › (the browser's own month calendar looks out of place). */
export function MonthPicker({ id, value, onChange, min, max, current }: Props) {
  const previous = shiftMonth(value, -1);
  const next = shiftMonth(value, 1);
  const canBack = !min || previous >= min;
  const canForward = !max || next <= max;
  return (
    <div className="flex items-center gap-2">
      <div id={id} className="flex items-center rounded-xl border border-line bg-surface shadow-card" role="group" aria-label="Mes">
        <button
          type="button"
          className="grid h-10 w-10 place-items-center rounded-l-xl text-muted hover:bg-surface-2 hover:text-text disabled:opacity-30"
          onClick={() => onChange(previous)}
          disabled={!canBack}
          aria-label="Mes anterior"
        >
          <ChevronIcon direction="left" size={18} />
        </button>
        <span className="min-w-40 px-2 text-center font-semibold" aria-live="polite">
          {monthLabel(value)}
        </span>
        <button
          type="button"
          className="grid h-10 w-10 place-items-center rounded-r-xl text-muted hover:bg-surface-2 hover:text-text disabled:opacity-30"
          onClick={() => onChange(next)}
          disabled={!canForward}
          aria-label="Mes siguiente"
        >
          <ChevronIcon direction="right" size={18} />
        </button>
      </div>
      {current && value !== current && (
        <button type="button" className="text-sm font-semibold text-accent hover:underline" onClick={() => onChange(current)}>
          Este mes
        </button>
      )}
    </div>
  );
}
