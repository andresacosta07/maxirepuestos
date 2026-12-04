import type { ReactNode } from 'react';

export type Tone = 'accent' | 'ok' | 'warn' | 'mechanic' | 'neutral';

/** Los colores de las tarjetas del cierre: el ícono (`chip`), el borde izquierdo (`edge`) y el anillo de la elegida (`ring`). */
export const TONES: Record<Tone, { chip: string; edge: string; ring: string }> = {
  accent: { chip: 'bg-accent-soft text-accent', edge: 'border-l-[var(--color-accent)]', ring: 'ring-[var(--color-accent)]' },
  ok: { chip: 'bg-ok-soft text-ok', edge: 'border-l-[var(--color-ok)]', ring: 'ring-[var(--color-ok)]' },
  warn: { chip: 'bg-warn-soft text-warn', edge: 'border-l-[var(--color-warn)]', ring: 'ring-[var(--color-warn)]' },
  mechanic: { chip: 'bg-[#7c3aed1a] text-[#6d28d9] dark:text-[#a78bfa]', edge: 'border-l-[#7c3aed]', ring: 'ring-[#7c3aed]' },
  neutral: { chip: 'bg-surface-2 text-muted', edge: 'border-l-[var(--color-line)]', ring: 'ring-[var(--color-muted)]' },
};

/** Una cifra del día en una tarjeta con ícono y borde de color. */
export function Stat({ label, value, hint, tone, icon }: { label: string; value: string; hint?: string; tone: Tone; icon: ReactNode }) {
  return (
    <div className={`card flex gap-3 border-l-4 p-4 ${TONES[tone].edge}`}>
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${TONES[tone].chip}`}>{icon}</span>
      <div className="min-w-0">
        <p className="text-sm text-muted">{label}</p>
        <p className="tabular text-xl font-semibold">{value}</p>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
    </div>
  );
}
