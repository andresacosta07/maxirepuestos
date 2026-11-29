import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { formatCop, type Granularity, type SeriesPoint } from '@maxi/shared';
import { formatInt } from '../../lib/format';
import { niceTicks, pointLabel } from './dashboardMath';

/**
 * Gráficos del tablero, hechos a mano en SVG/HTML (sin librerías). Reglas de la guía de visualización: barras de máximo 24 px
 * con la punta redondeada y la base recta, líneas de 2 px, una sola escala, cuadrícula de 1 px suave, leyenda con dos o más
 * series, información al pasar el mouse o con el teclado (nunca la única forma de leer un valor: siempre hay vista de tabla) y
 * los textos con los colores de texto (nunca con el color de la serie).
 */

/** El ancho disponible del contenedor (se actualiza al cambiar el tamaño de la ventana). */
function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry?.contentRect.width ?? 0)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** Barra con la punta redondeada (4 px) y la base recta, creciendo desde la línea base (hacia arriba o hacia abajo). */
function columnPath(x: number, width: number, base: number, top: number): string {
  const h = Math.abs(base - top);
  if (h < 0.5) return '';
  const r = Math.min(4, width / 2, h);
  if (top < base) return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + width - r}Q${x + width},${top} ${x + width},${top + r}V${base}Z`;
  return `M${x},${base}V${top - r}Q${x},${top} ${x + r},${top}H${x + width - r}Q${x + width},${top} ${x + width},${top - r}V${base}Z`;
}

const PLOT_HEIGHT = 220;
const AXIS_BAND = 28;
// Espacio para los pesos completos del eje («$ 3.000.000»).
const LEFT = 92;
const RIGHT = 12;
const TOP = 12;

/** La línea corta que identifica una serie en la leyenda y en la información emergente. */
export const LineKey = ({ color }: { color: string }) => (
  <span aria-hidden="true" className="inline-block h-0.5 w-3.5 shrink-0 rounded-full" style={{ background: color }} />
);
export const BoxKey = ({ color }: { color: string }) => (
  <span aria-hidden="true" className="inline-block h-3 w-3 shrink-0 rounded-[3px]" style={{ background: color }} />
);

/**
 * Ventas en el tiempo: columnas de ventas y una línea de utilidad, en la MISMA escala de pesos. Una línea vertical marca el punto
 * más cercano al puntero; con el teclado (flechas, Inicio, Fin) se recorre punto por punto.
 */
export function SalesChart({ points, granularity }: { points: readonly SeriesPoint[]; granularity: Granularity }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const plotWidth = Math.max(0, width - LEFT - RIGHT);
  const n = points.length;
  const band = n > 0 ? plotWidth / n : 0;
  const barWidth = Math.max(2, Math.min(24, band * 0.62));

  const max = Math.max(0, ...points.map((p) => Math.max(p.revenue, p.profit)));
  const ticks = niceTicks(max);
  const step = ticks[1] ?? 1;
  const minValue = Math.min(0, ...points.map((p) => p.profit));
  const negatives: number[] = [];
  for (let v = -step; v > minValue - step; v -= step) negatives.unshift(v);
  const allTicks = [...negatives, ...ticks];
  const top = allTicks[allTicks.length - 1] ?? 1;
  const bottom = allTicks[0] ?? 0;
  const y = (v: number) => TOP + ((top - v) / (top - bottom || 1)) * PLOT_HEIGHT;
  const x = (i: number) => LEFT + band * i + band / 2;
  const base = y(0);

  // Etiquetas del eje X sin chocar: una cada `every` puntos (cada etiqueta necesita ~70 px).
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotWidth / 70))));
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.profit).toFixed(1)}`).join('');
  const current = active !== null ? points[active] : undefined;

  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const index = Math.floor((event.clientX - rect.left - LEFT) / (band || 1));
    setActive(index >= 0 && index < n ? index : null);
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, (i: number) => number> = {
      ArrowRight: (i) => Math.min(n - 1, i + 1),
      ArrowLeft: (i) => Math.max(0, i - 1),
      Home: () => 0,
      End: () => n - 1,
    };
    const move = moves[event.key];
    if (!move || n === 0) return;
    event.preventDefault();
    setActive((i) => move(i ?? n - 1));
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-muted">
        <span className="flex items-center gap-2">
          <BoxKey color="var(--viz-1)" /> Ventas
        </span>
        <span className="flex items-center gap-2">
          <LineKey color="var(--viz-2)" /> Utilidad
        </span>
        <span className="text-xs">
          Pasa el mouse sobre el gráfico (o usa las flechas del teclado) para ver cada{' '}
          {granularity === 'DAY' ? 'día' : granularity === 'WEEK' ? 'semana' : 'mes'}.
        </span>
      </div>
      <div
        ref={box}
        className="relative rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-accent"
        tabIndex={0}
        role="group"
        aria-label="Ventas y utilidad en el tiempo. Usa las flechas para recorrer los puntos."
        onKeyDown={onKey}
        onFocus={() => setActive((i) => i ?? (n > 0 ? n - 1 : null))}
        onBlur={() => setActive(null)}
      >
        {width > 0 && (
          <svg
            width={width}
            height={TOP + PLOT_HEIGHT + AXIS_BAND}
            onPointerMove={pick}
            onPointerLeave={() => setActive(null)}
            aria-hidden="true"
            className="block touch-pan-y"
          >
            {allTicks.map((t) => (
              <g key={t}>
                <line x1={LEFT} x2={width - RIGHT} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--viz-axis)' : 'var(--viz-grid)'} strokeWidth={1} />
                <text x={LEFT - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted text-[11px] tabular">
                  {formatCop(t)}
                </text>
              </g>
            ))}
            {current && <line x1={x(active ?? 0)} x2={x(active ?? 0)} y1={TOP} y2={TOP + PLOT_HEIGHT} stroke="var(--viz-axis)" strokeWidth={1} />}
            {points.map((p, i) => (
              <path
                key={p.from}
                d={columnPath(x(i) - barWidth / 2, barWidth, base, y(p.revenue))}
                fill="var(--viz-1)"
                opacity={active === null || active === i ? 1 : 0.55}
              />
            ))}
            {n > 1 && <path d={line} fill="none" stroke="var(--viz-2)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
            {current && <circle cx={x(active ?? 0)} cy={y(current.profit)} r={4} fill="var(--viz-2)" stroke="var(--surface)" strokeWidth={2} />}
            {n === 1 && current === undefined && (
              <circle cx={x(0)} cy={y(points[0]?.profit ?? 0)} r={4} fill="var(--viz-2)" stroke="var(--surface)" strokeWidth={2} />
            )}
            {points.map((p, i) =>
              i % every === 0 ? (
                <text key={p.from} x={x(i)} y={TOP + PLOT_HEIGHT + 18} textAnchor="middle" className="fill-muted text-[11px]">
                  {pointLabel(p, granularity)}
                </text>
              ) : null,
            )}
          </svg>
        )}
        {current && (
          <div
            role="status"
            className="pointer-events-none absolute top-1 z-10 min-w-44 rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-pop"
            style={x(active ?? 0) > width / 2 ? { right: width - x(active ?? 0) + 10 } : { left: x(active ?? 0) + 10 }}
          >
            <p className="mb-1 text-xs font-semibold text-muted">{pointLabel(current, granularity)}</p>
            <p className="flex items-center gap-2">
              <BoxKey color="var(--viz-1)" />
              <strong className="tabular">{formatCop(current.revenue)}</strong>
              <span className="text-muted">ventas</span>
            </p>
            <p className="flex items-center gap-2">
              <LineKey color="var(--viz-2)" />
              <strong className="tabular">{formatCop(current.profit)}</strong>
              <span className="text-muted">utilidad</span>
            </p>
            <p className="mt-1 text-xs text-muted">
              {formatInt(current.salesCount)} {current.salesCount === 1 ? 'venta' : 'ventas'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export interface BarRow {
  id: string;
  label: string;
  value: number;
  /** Texto del valor al final de la barra. */
  valueLabel: string;
  /** Detalle debajo del nombre (unidades, repuesto estrella…). */
  detail?: ReactNode;
}

/** Barras horizontales ordenadas (un solo color: una sola serie), con el valor escrito al final de cada barra. */
export function RankedBars({ rows, label }: { rows: readonly BarRow[]; label: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3" aria-label={label}>
      {rows.map((r) => (
        <li key={r.id} className="group">
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium" title={r.label}>
              {r.label}
            </span>
            <span className="tabular shrink-0 font-semibold">{r.valueLabel}</span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-surface-2" aria-hidden="true">
            <div
              className="h-full rounded-r-[4px] bg-viz-1 transition-[width,opacity] duration-500 group-hover:opacity-80"
              style={{ width: `${Math.max(r.value > 0 ? 1.5 : 0, (r.value / max) * 100)}%` }}
            />
          </div>
          {r.detail && <div className="mt-1 text-xs text-muted">{r.detail}</div>}
        </li>
      ))}
    </ul>
  );
}
