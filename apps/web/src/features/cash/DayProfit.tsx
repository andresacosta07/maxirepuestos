import { useState, type ReactNode } from 'react';
import { PROFIT_LINE_TYPES, dayUtility, formatCop, type PendingClose, type ProfitLine, type ProfitLineType } from '@maxi/shared';
import { BagIcon, BoxIcon, ChevronIcon, HistoryIcon, WrenchIcon } from '../../components/Icons';
import { formatPct } from '../../lib/format';
import { Difference } from './CashCount';
import { FigureRow } from './FigureRow';
import { TONES, type Tone } from './Stat';
import type { DayView } from './cashQueries';
import { changedListPrice, firstProfitType, kindCount, kindTotal, lineTotals, markupOf } from './profitMath';

interface Kind {
  label: string;
  tone: Tone;
  icon: ReactNode;
  /** Cómo se calcula, en pocas palabras. */
  rule: string;
  unit: [one: string, many: string];
  /** La columna del nombre. */
  itemLabel: string;
  soldLabel: string;
  /** La columna de lo que se descuenta (null = no hay: los repuestos de segunda son todo ganancia). */
  costLabel: string | null;
  profitLabel: string;
  /** Mostrar la cantidad y la utilidad sobre el costo (no en la mano de obra). */
  perUnit: boolean;
  empty: string;
}

const KINDS: Record<ProfitLineType, Kind> = {
  PRODUCT: {
    label: 'Repuestos del inventario',
    tone: 'accent',
    icon: <BoxIcon />,
    rule: 'Precio − costo con IVA',
    unit: ['unidad', 'unidades'],
    itemLabel: 'Repuesto',
    soldLabel: 'Vendido',
    costLabel: 'Costo con IVA',
    profitLabel: 'Ganancia',
    perUnit: true,
    empty: 'Este día no se vendieron repuestos del inventario.',
  },
  USED_PART: {
    label: 'Repuestos de segunda',
    tone: 'ok',
    icon: <HistoryIcon />,
    rule: 'Todo es del taller',
    unit: ['unidad', 'unidades'],
    itemLabel: 'Descripción',
    soldLabel: 'Vendido',
    costLabel: null,
    profitLabel: 'Ganancia',
    perUnit: true,
    empty: 'Este día no se vendieron repuestos de segunda.',
  },
  OUTSIDE_PART: {
    label: 'Comprados por fuera y revendidos',
    tone: 'warn',
    icon: <BagIcon />,
    rule: 'Venta − lo que costó',
    unit: ['repuesto', 'repuestos'],
    itemLabel: 'Descripción',
    soldLabel: 'Vendido',
    costLabel: 'Lo que costó',
    profitLabel: 'Ganancia',
    perUnit: true,
    empty: 'Este día no se revendieron repuestos comprados por fuera.',
  },
  LABOR: {
    label: 'Mano de obra del taller',
    tone: 'mechanic',
    icon: <WrenchIcon />,
    rule: 'La mitad que queda en el taller',
    unit: ['trabajo', 'trabajos'],
    itemLabel: 'Trabajo',
    soldLabel: 'Cobrado',
    costLabel: 'Mecánico (50 %)',
    profitLabel: 'Taller (50 %)',
    perUnit: false,
    empty: 'Este día no hubo mano de obra.',
  },
};

const plural = (n: number, [one, many]: [string, string]): string => `${n} ${n === 1 ? one : many}`;
const profitColor = (value: number): string => (value > 0 ? 'text-ok' : value < 0 ? 'text-danger' : 'text-muted');

/** Una tarjeta por tipo de ganancia; la elegida muestra su detalle debajo. */
function KindTile({ type, total, count, active, onSelect }: { type: ProfitLineType; total: number; count: number; active: boolean; onSelect: () => void }) {
  const kind = KINDS[type];
  const tone = TONES[kind.tone];
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-controls="day-profit-detail"
      onClick={onSelect}
      className={`flex h-full w-full items-center gap-3 rounded-2xl border border-l-4 border-line bg-surface p-4 text-left shadow-[var(--elev-card)] transition-colors ${tone.edge} ${active ? `ring-2 ${tone.ring}` : 'hover:bg-surface-2'}`}
    >
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tone.chip}`}>{kind.icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-muted">{kind.label}</span>
        <span className={`tabular block text-xl font-semibold ${total === 0 ? 'text-muted' : ''}`}>{formatCop(total)}</span>
        <span className="block text-xs text-muted">{count > 0 ? `${kind.rule} · ${plural(count, kind.unit)}` : 'Nada este día'}</span>
      </span>
      <ChevronIcon direction={active ? 'down' : 'right'} className="shrink-0 text-muted" />
    </button>
  );
}

/** El nombre de la línea, con lo que ayuda a revisarla (marca y referencia, cuenta de la compra, mecánico, precio cambiado). */
function ItemCell({ line }: { line: ProfitLine }) {
  const listPrice = changedListPrice(line);
  return (
    <td className="px-3 py-2.5">
      <span className="line-clamp-2 font-semibold" title={line.name}>
        {line.name}
      </span>
      {line.detail && <span className="block text-xs text-muted">{line.detail}</span>}
      {listPrice !== null && <span className="block text-xs font-medium text-warn">Precio cambiado: el sistema decía {formatCop(listPrice)}</span>}
    </td>
  );
}

/** Las líneas de un tipo de ganancia, una por fila, con su total al final. */
function KindTable({ type, lines }: { type: ProfitLineType; lines: readonly ProfitLine[] }) {
  const kind = KINDS[type];
  if (lines.length === 0) return <p className="m-4 rounded-xl bg-surface-2 px-4 py-6 text-center text-sm text-muted">{kind.empty}</p>;
  const totals = lineTotals(lines);
  const headers = ['Venta', kind.itemLabel, ...(kind.perUnit ? ['Cant.'] : []), kind.soldLabel, ...(kind.costLabel ? [kind.costLabel] : []), kind.profitLabel];
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <caption className="sr-only">Ganancia de {kind.label.toLowerCase()}, línea por línea</caption>
        <thead className="text-xs uppercase tracking-wide text-muted">
          <tr>
            {headers.map((h, i) => (
              <th key={h} scope="col" className={`px-3 py-3 font-semibold ${i > 1 ? 'text-right' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((line, i) => {
            const markup = kind.perUnit ? markupOf(line) : null;
            return (
              <tr key={`${line.saleId}-${i}`} className="border-t border-line align-top">
                <td className="whitespace-nowrap px-3 py-2.5">
                  <span className="tabular font-medium">{line.saleCode}</span>
                  {line.onCredit && <span className="badge mt-1 flex w-fit bg-warn-soft !text-xs text-warn">A crédito</span>}
                </td>
                <ItemCell line={line} />
                {kind.perUnit && <td className="tabular px-3 py-2.5 text-right">{line.quantity}</td>}
                <td className="tabular whitespace-nowrap px-3 py-2.5 text-right">
                  {formatCop(line.sold)}
                  {line.quantity > 1 && kind.perUnit && (
                    <span className="block text-xs text-muted">
                      {line.quantity} × {formatCop(line.sold / line.quantity)}
                    </span>
                  )}
                </td>
                {kind.costLabel && (
                  <td className="tabular whitespace-nowrap px-3 py-2.5 text-right">
                    {line.cost === null ? (
                      <span className="badge bg-warn-soft text-warn" title="Este repuesto no tenía costo guardado: todo lo vendido cuenta como ganancia">
                        Sin costo
                      </span>
                    ) : (
                      formatCop(line.cost)
                    )}
                  </td>
                )}
                <td className="whitespace-nowrap px-3 py-2.5 text-right">
                  <span className={`tabular font-semibold ${profitColor(line.profit)}`}>{formatCop(line.profit)}</span>
                  {markup !== null && <span className="block text-xs text-muted">{formatPct(markup)} sobre el costo</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-line bg-surface-2 font-semibold">
            <th scope="row" className="px-3 py-3" colSpan={2}>
              Total
            </th>
            {kind.perUnit && <td className="tabular px-3 py-3 text-right">{totals.quantity}</td>}
            <td className="tabular px-3 py-3 text-right">{formatCop(totals.sold)}</td>
            {kind.costLabel && <td className="tabular px-3 py-3 text-right">{formatCop(totals.cost)}</td>}
            <td className={`tabular px-3 py-3 text-right text-base font-bold ${profitColor(totals.profit)}`}>{formatCop(totals.profit)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** De la ganancia de las ventas a la utilidad del día: la misma cuenta del cierre de mes. */
function UtilityCard({ view, pending }: { view: DayView; pending: PendingClose }) {
  const { totals, expenses, commissions } = view.profit;
  const open = view.status === 'OPEN';
  const utility = dayUtility(totals, expenses, pending);
  const lunch = expenses.expensesLunch + pending.lunch;
  return (
    <section className="card p-4" aria-labelledby="day-utility-title">
      <h4 id="day-utility-title" className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">
        Utilidad del día
      </h4>
      <dl>
        <FigureRow label="Ganancia de las ventas" value={totals.gross} />
        <FigureRow label="Comisiones de Mercado Libre" value={totals.commission} minus />
        {commissions.length > 0 && (
          <p className="-mt-1 mb-1 text-xs text-muted">{commissions.map((c) => `${c.saleCode}: ${formatCop(c.amount)}`).join(' · ')}</p>
        )}
        <FigureRow label="Gastos varios" value={expenses.expensesMisc} minus />
        <FigureRow label={open && pending.lunch > 0 ? 'Almuerzos (al cerrar)' : 'Almuerzos'} value={lunch} minus />
        <FigureRow label="Comisiones y cargos" value={expenses.expensesFees} minus />
        <FigureRow label="Arriendo y servicios pagados" value={expenses.expensesBills} minus />
        {/* Fletes con IVA de los pedidos cuya factura quedó pagada este día (contado o crédito; 2026-12-12). */}
        <FigureRow label="Fletes de mercancía pagados" value={expenses.expensesFreight} minus />
        <div className="flex items-center justify-between gap-3 py-1">
          <dt className="text-muted">{open ? 'Descuadre (según lo contado)' : 'Descuadre del día'}</dt>
          <dd>
            <Difference value={expenses.discrepancy + pending.discrepancy} />
          </dd>
        </div>
      </dl>
      <div
        className={`mt-3 flex items-center justify-between gap-3 rounded-xl px-4 py-3 ${utility >= 0 ? 'bg-ok-soft text-ok' : 'bg-danger-soft text-danger'}`}
      >
        <span className="font-semibold">Utilidad del día</span>
        <span className="tabular text-2xl font-bold">{formatCop(utility)}</span>
      </div>
    </section>
  );
}

/**
 * GANANCIA DEL DÍA (2026-12-04, pedido del usuario para revisar el cierre): lo que ganaron los repuestos del inventario, los de
 * segunda, los comprados por fuera y la mano de obra del taller, cada uno con su detalle línea por línea, y la utilidad del día.
 */
export function DayProfit({ view, pending }: { view: DayView; pending: PendingClose }) {
  const [active, setActive] = useState<ProfitLineType>(() => firstProfitType(view.profit));
  const { lines, totals, salesCount } = view.profit;
  const kind = KINDS[active];

  return (
    <section className="space-y-3" aria-labelledby="profit-title" data-tour="cash-profit">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="profit-title" className="text-sm font-semibold uppercase tracking-wide text-muted">
          Ganancia del día
        </h3>
        <p className="text-xs text-muted">
          {salesCount === 0
            ? 'Este día no hay ventas (las anuladas no cuentan).'
            : `${plural(salesCount, ['venta', 'ventas'])} sin anular, también las que quedaron a crédito · toca un tipo para ver su detalle`}
        </p>
      </div>

      {/* Las 4 tarjetas (2 × 2) al lado de la utilidad, de la misma altura; el detalle va debajo a todo el ancho (crece sin dejar huecos). */}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="grid auto-rows-fr gap-3 sm:grid-cols-2">
          {PROFIT_LINE_TYPES.map((type) => (
            <KindTile
              key={type}
              type={type}
              total={kindTotal(totals, type)}
              count={kindCount(type, lines[type])}
              active={active === type}
              onSelect={() => setActive(type)}
            />
          ))}
        </div>
        <UtilityCard view={view} pending={pending} />
      </div>

      <div id="day-profit-detail" role="region" aria-labelledby="day-profit-detail-title" className="card overflow-hidden">
        <div className={`flex flex-wrap items-center justify-between gap-2 border-b border-l-4 border-line px-4 py-3 ${TONES[kind.tone].edge}`}>
          <h4 id="day-profit-detail-title" className="font-semibold">
            {kind.label}
          </h4>
          <span className="text-xs text-muted">{kind.rule}</span>
        </div>
        <KindTable type={active} lines={lines[active]} />
      </div>
    </section>
  );
}
