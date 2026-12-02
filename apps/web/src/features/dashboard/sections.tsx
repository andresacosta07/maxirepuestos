import { useState, type ReactNode } from 'react';
import { COVER_DAYS_OPTIONS, changePct, formatCop, productDetail, productName, type Dashboard, type DashboardProduct } from '@maxi/shared';
import { ArrowUpIcon, AlertIcon } from '../../components/Icons';
import { InfoTip } from '../../components/InfoTip';
import { formatInt, formatPct } from '../../lib/format';
import type { GlossaryKey } from '../../lib/glossary';
import { RankedBars, SalesChart } from './charts';
import { coverageTone, deltaTone, longDate, paceLabel, pointLabel, type Tone } from './dashboardMath';

const TONE_TEXT: Record<Tone, string> = { ok: 'text-ok', warn: 'text-warn', danger: 'text-danger', muted: 'text-muted' };
const TONE_BADGE: Record<Tone, string> = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger',
  muted: 'bg-surface-2 text-muted',
};

/** Encabezado de cada sección: título, ayuda opcional y una línea que explica qué se ve. */
function SectionTitle({ id, title, hint, children, aside }: { id?: string; title: string; hint?: ReactNode; children?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 id={id} className="flex items-center text-xl font-semibold">
          {title}
          {hint}
        </h2>
        {children && <p className="max-w-3xl text-sm text-muted">{children}</p>}
      </div>
      {aside}
    </div>
  );
}

/** El cambio contra el período anterior: flecha + porcentaje + texto (nunca solo el color). */
function Delta({ current, previous, onDark }: { current: number; previous: number; onDark?: boolean }) {
  const change = changePct(current, previous);
  const tone = deltaTone(change);
  const muted = onDark ? 'text-white/80' : 'text-muted';
  if (change === null) return <span className={'text-xs ' + muted}>Sin datos del período anterior</span>;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${onDark ? 'text-white' : TONE_TEXT[tone]}`}>
      {tone !== 'muted' && <ArrowUpIcon size={14} className={change < 0 ? 'rotate-180' : ''} />}
      {tone === 'muted' ? 'Igual' : `${change > 0 ? '+' : ''}${formatPct(change)}`}
      <span className={`font-normal ${muted}`}>vs. período anterior</span>
    </span>
  );
}

/** Tarjeta de un número: etiqueta, valor (cifras proporcionales, no tabulares) y una línea de apoyo. */
function Tile({ label, value, sub, term, accent }: { label: string; value: string; sub?: ReactNode; term?: GlossaryKey; accent?: string }) {
  return (
    <div className="card relative overflow-hidden p-4">
      {accent && <span className={`absolute inset-x-0 top-0 h-1 ${accent}`} aria-hidden="true" />}
      <p className="flex items-center text-sm text-muted">
        {label}
        {term && <InfoTip term={term} label={label.toLowerCase()} />}
      </p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
    </div>
  );
}

/** El nombre del repuesto (categoría · aplicación) y debajo, en pequeño, marca, referencia, posición y lado. */
export function ProductCell({ product }: { product: DashboardProduct }) {
  const name = productName(product);
  const detail = productDetail(product);
  return (
    <div className="min-w-0 flex-1">
      <p className="truncate font-medium" title={name}>
        {name}
        {!product.isActive && <span className="badge ml-2 bg-surface-2 text-muted">Desactivado</span>}
      </p>
      <p className="truncate text-xs text-muted" title={detail}>
        {detail}
      </p>
    </div>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-lg bg-surface-2 px-4 py-8 text-center text-sm text-muted">{children}</p>;

// ---------- Valor de la mercancía ----------

export function StockSection({ data }: { data: Dashboard }) {
  const inv = data.inventory;
  const margin = inv.costValue > 0 ? inv.potentialProfit / inv.costValue : null;
  return (
    <section data-tour="dash-stock" aria-labelledby="dash-stock-title">
      <SectionTitle id="dash-stock-title" title="Valor de la mercancía">
        Lo que había al final del {longDate(inv.asOf)}: {formatInt(inv.products)} productos y {formatInt(inv.units)} unidades
        {data.category ? ` de ${data.category.name}` : ''}, con los precios de hoy.
      </SectionTitle>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="A precio bruto" value={formatCop(inv.grossValue)} term="stockGross" accent="bg-surface-2" sub="Según las listas de los proveedores" />
        <Tile label="A costo con IVA" value={formatCop(inv.costValue)} term="stockCost" accent="bg-accent" sub="Lo que tienes invertido" />
        <Tile label="A precio de venta" value={formatCop(inv.saleValue)} term="stockSale" accent="bg-ok" sub="Si vendes todo lo que hay" />
        <Tile
          label="Ganancia si vendes todo"
          value={formatCop(inv.potentialProfit)}
          term="stockProfit"
          accent="bg-[var(--color-brand-red)]"
          sub={margin === null ? undefined : `${formatPct(margin)} sobre el costo`}
        />
      </div>
      {inv.missingCost > 0 && (
        <p className="mt-3 flex items-center gap-2 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
          <AlertIcon size={16} />
          {formatInt(inv.missingCost)} {inv.missingCost === 1 ? 'producto con unidades no tiene' : 'productos con unidades no tienen'} precio bruto: su costo
          cuenta como $ 0 (el valor real es mayor). Complétalo en Inventario.
        </p>
      )}
      {inv.units === 0 && <Empty>No había mercancía en esa fecha{data.category ? ' en esta categoría' : ''}.</Empty>}
    </section>
  );
}

/**
 * El valor de la mercancía por categoría. Va DEBAJO de las ventas (2026-12-02, decisión del usuario): primero cuánto hay y cuánto
 * se vendió; después el detalle por categoría.
 */
export function StockByCategorySection({ data }: { data: Dashboard }) {
  const inv = data.inventory;
  if (inv.byCategory.length <= 1) return null;
  return (
    <section className="card p-5" aria-labelledby="dash-stock-cat-title">
      <h3 id="dash-stock-cat-title" className="mb-4 font-semibold">
        Por categoría (a precio de venta)
      </h3>
      <RankedBars
        label="Valor de la mercancía por categoría"
        rows={inv.byCategory.map((c) => ({
          id: c.categoryId,
          label: c.categoryName,
          value: c.saleValue,
          valueLabel: formatCop(c.saleValue),
          detail: `${formatInt(c.units)} unid. · costo con IVA ${formatCop(c.costValue)} · bruto ${formatCop(c.grossValue)}`,
        }))}
      />
    </section>
  );
}

// ---------- Ventas ----------

export function SalesSection({ data }: { data: Dashboard }) {
  const { current: now, previous: before, series } = data.sales;
  const [asTable, setAsTable] = useState(false);
  const scoped = data.category !== null;
  return (
    <section data-tour="dash-sales" aria-labelledby="dash-sales-title">
      <SectionTitle id="dash-sales-title" title="Ventas del período">
        {scoped
          ? `Solo los repuestos de ${data.category?.name}: la mano de obra y lo demás no se reparten por categoría.`
          : 'Ventas no anuladas, comparadas con el período anterior de la misma duración.'}
      </SectionTitle>
      <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr_1fr]">
        <div className="relative overflow-hidden rounded-2xl border border-line bg-gradient-to-br from-[#1134c3] to-[#0b2490] p-5 text-white shadow-[var(--elev-card)] lg:row-span-2">
          <p className="text-sm text-white/80">Ventas</p>
          <p className="mt-1 text-5xl font-semibold tracking-tight">{formatCop(now.revenue)}</p>
          <p className="mt-2 text-sm text-white/85">
            {formatInt(now.salesCount)} {now.salesCount === 1 ? 'venta' : 'ventas'} · {formatInt(now.unitsSold)} repuestos vendidos
          </p>
          <div className="mt-4 inline-flex rounded-lg bg-white/15 px-2 py-1">
            <Delta current={now.revenue} previous={before.revenue} onDark />
          </div>
          <svg className="pointer-events-none absolute -bottom-6 -right-6 opacity-15" width="160" height="160" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 20h16M7 16v-5M12 16V7M17 16v-8" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </div>
        <Tile label="Utilidad" value={formatCop(now.profit)} term="salesProfit" sub={<Delta current={now.profit} previous={before.profit} />} />
        <Tile label="Margen" value={now.marginPct === null ? '—' : formatPct(now.marginPct)} sub="Utilidad sobre lo vendido" />
        <Tile
          label="Ticket promedio"
          value={now.avgTicket === null ? '—' : formatCop(now.avgTicket)}
          sub={<Delta current={now.avgTicket ?? 0} previous={before.avgTicket ?? 0} />}
        />
        <Tile
          label={scoped ? 'Repuestos vendidos' : 'Por cobrar (crédito)'}
          value={scoped ? formatInt(now.unitsSold) : formatCop(now.receivable)}
          sub={scoped ? undefined : `Mano de obra ${formatCop(now.labor)}${now.commissions > 0 ? ` · comisiones ${formatCop(now.commissions)}` : ''}`}
        />
      </div>

      <div className="card mt-4 p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">
            Ventas y utilidad {data.range.granularity === 'DAY' ? 'por día' : data.range.granularity === 'WEEK' ? 'por semana' : 'por mes'}
          </h3>
          <button type="button" className="btn btn-ghost !min-h-8 !px-2 text-sm" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}>
            {asTable ? 'Ver gráfico' : 'Ver como tabla'}
          </button>
        </div>
        {now.salesCount === 0 ? (
          <Empty>No hubo ventas en este período{scoped ? ' de esta categoría' : ''}.</Empty>
        ) : asTable ? (
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Ventas y utilidad del período</caption>
              <thead className="sticky top-0 bg-surface text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-2 py-2 text-left">
                    Período
                  </th>
                  <th scope="col" className="px-2 py-2 text-right">
                    Ventas
                  </th>
                  <th scope="col" className="px-2 py-2 text-right">
                    Utilidad
                  </th>
                  <th scope="col" className="px-2 py-2 text-right">
                    N.º de ventas
                  </th>
                </tr>
              </thead>
              <tbody>
                {series.map((p) => (
                  <tr key={p.from} className="border-t border-line">
                    <td className="px-2 py-1.5">{pointLabel(p, data.range.granularity)}</td>
                    <td className="tabular px-2 py-1.5 text-right">{formatCop(p.revenue)}</td>
                    <td className={`tabular px-2 py-1.5 text-right ${p.profit < 0 ? 'text-danger' : ''}`}>{formatCop(p.profit)}</td>
                    <td className="tabular px-2 py-1.5 text-right">{formatInt(p.salesCount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <SalesChart points={series} granularity={data.range.granularity} />
        )}
      </div>
    </section>
  );
}

// ---------- Qué se vende ----------

export function BestSellersSection({ data }: { data: Dashboard }) {
  const maxUnits = Math.max(1, ...data.topProducts.map((p) => p.units));
  return (
    <section data-tour="dash-categories" aria-label="Qué se vende más" className="grid gap-4 lg:grid-cols-2">
      <div className="card p-5">
        <SectionTitle title="Ventas por categoría">Cada categoría con su repuesto estrella (el que más unidades vendió).</SectionTitle>
        {data.sales.byCategory.length === 0 ? (
          <Empty>Sin ventas de repuestos en el período.</Empty>
        ) : (
          <RankedBars
            label="Ventas por categoría"
            rows={data.sales.byCategory.map((c) => ({
              id: c.category.id,
              label: c.category.name,
              value: c.revenue,
              valueLabel: formatCop(c.revenue),
              detail: (
                <>
                  {formatInt(c.units)} unid. · utilidad {formatCop(c.profit)} ·{' '}
                  <span className="font-semibold text-text">
                    ★ {productName(c.top.product)} ({productDetail(c.top.product)})
                  </span>{' '}
                  ({formatInt(c.top.units)} unid.)
                </>
              ),
            }))}
          />
        )}
      </div>

      <div className="card p-5">
        <SectionTitle title="Los 10 más vendidos">En unidades, con el stock que tienen hoy.</SectionTitle>
        {data.topProducts.length === 0 ? (
          <Empty>Sin ventas de repuestos en el período.</Empty>
        ) : (
          <ol className="space-y-3">
            {data.topProducts.map((p, i) => (
              <li key={p.product.id} className="grid grid-cols-[1.5rem_1fr_auto] items-start gap-3">
                <span className="tabular mt-0.5 text-sm font-semibold text-muted">{i + 1}</span>
                <div className="min-w-0">
                  <ProductCell product={p.product} />
                  <div className="mt-1 h-1.5 rounded-r-[4px] bg-viz-1" style={{ width: `${(p.units / maxUnits) * 100}%` }} aria-hidden="true" />
                </div>
                <div className="text-right text-sm">
                  <p className="tabular font-semibold">{formatInt(p.units)} unid.</p>
                  <p className="tabular text-xs text-muted">{formatCop(p.revenue)} en ventas</p>
                  <p className={`tabular text-xs ${p.stock === 0 ? 'font-semibold text-danger' : 'text-muted'}`}>
                    {p.stock === 0 ? 'Agotado' : `Stock hoy: ${formatInt(p.stock)}`}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

// ---------- Qué pedir ----------

export function RestockSection({ data, coverDays, onCoverDays }: { data: Dashboard; coverDays: number; onCoverDays: (days: number) => void }) {
  const { restock } = data;
  return (
    <section data-tour="dash-restock" aria-labelledby="dash-restock-title" className="card p-5">
      <SectionTitle
        id="dash-restock-title"
        title="¿Qué pedir? Según lo que se vende"
        hint={<InfoTip term="suggestedOrder" label="cómo se calcula lo sugerido" />}
        aside={
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted">Pedir para</span>
            <div className="inline-flex rounded-lg border border-line p-0.5" role="group" aria-label="Días que debe cubrir el pedido">
              {COVER_DAYS_OPTIONS.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={coverDays === d}
                  onClick={() => onCoverDays(d)}
                  className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${coverDays === d ? 'bg-brand-blue text-white' : 'text-muted hover:bg-surface-2'}`}
                >
                  {d} días
                </button>
              ))}
            </div>
          </div>
        }
      >
        Con el ritmo de venta del período: cuántos días te dura el stock y cuánto pedir para {coverDays} días, descontando lo que ya viene en camino. Primero lo
        que se acaba antes.
      </SectionTitle>
      {restock.items.length === 0 ? (
        <Empty>Con lo que se vendió en el período, el stock y lo pedido alcanzan para {coverDays} días. No hace falta pedir nada.</Empty>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <caption className="sr-only">Repuestos que conviene pedir</caption>
              <thead className="text-xs uppercase tracking-wide text-muted">
                <tr className="border-b border-line">
                  <th scope="col" className="px-2 py-2 text-left">
                    Repuesto
                  </th>
                  <th scope="col" className="px-2 py-2 text-right">
                    Vendidos
                  </th>
                  <th scope="col" className="px-2 py-2 text-left">
                    Ritmo
                  </th>
                  <th scope="col" className="px-2 py-2 text-right">
                    Stock hoy
                  </th>
                  <th scope="col" className="px-2 py-2 text-right">
                    En camino
                  </th>
                  <th scope="col" className="px-2 py-2 text-left">
                    <span className="flex items-center">
                      Alcanza para <InfoTip term="coverage" label="alcanza para" />
                    </span>
                  </th>
                  <th scope="col" className="px-2 py-2 text-right">
                    Sugerido
                  </th>
                </tr>
              </thead>
              <tbody>
                {restock.items.map((i) => {
                  const tone = coverageTone(i.coverageDays, coverDays);
                  return (
                    <tr key={i.product.id} className="border-b border-line/70 align-top hover:bg-accent-soft/40">
                      <td className="max-w-72 px-2 py-2">
                        <ProductCell product={i.product} />
                        {i.product.supplier && <p className="text-xs text-muted">Proveedor: {i.product.supplier}</p>}
                      </td>
                      <td className="tabular px-2 py-2 text-right">{formatInt(i.units)}</td>
                      <td className="px-2 py-2 text-muted">{paceLabel(i.perDay)}</td>
                      <td className="tabular px-2 py-2 text-right">{formatInt(i.stock)}</td>
                      <td className="tabular px-2 py-2 text-right">{i.onOrder > 0 ? formatInt(i.onOrder) : '—'}</td>
                      <td className="px-2 py-2">
                        <span className={`badge ${TONE_BADGE[tone]}`}>
                          {i.stock === 0 ? 'Agotado' : i.coverageDays === null ? '—' : `${formatInt(i.coverageDays)} ${i.coverageDays === 1 ? 'día' : 'días'}`}
                        </span>
                      </td>
                      <td className="tabular px-2 py-2 text-right text-base font-semibold">{formatInt(i.suggested)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
            <span>
              {restock.total > restock.items.length
                ? `Se muestran los ${restock.items.length} más urgentes de ${formatInt(restock.total)}.`
                : `${formatInt(restock.total)} ${restock.total === 1 ? 'repuesto' : 'repuestos'} por pedir.`}{' '}
              Es una guía: la cantidad final la decides en Pedidos.
            </span>
            <a href="#/pedidos" className="btn btn-secondary !min-h-9">
              Ir a Pedidos
            </a>
          </div>
        </>
      )}
    </section>
  );
}

// ---------- Mercancía quieta ----------

export function IdleSection({ data }: { data: Dashboard }) {
  const { idle } = data;
  return (
    <section data-tour="dash-idle" aria-labelledby="dash-idle-title" className="card p-5">
      <SectionTitle id="dash-idle-title" title="Mercancía quieta" hint={<InfoTip term="idleStock" label="mercancía quieta" />}>
        Productos con unidades que no se vendieron ni una vez en el período: plata quieta. Revísalos antes de volver a pedirlos.
      </SectionTitle>
      {idle.count === 0 ? (
        <Empty>Todo lo que tiene unidades se vendió al menos una vez en el período.</Empty>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <div className="space-y-3">
            <div className="rounded-xl bg-warn-soft p-4">
              <p className="text-sm text-warn">Plata quieta (a costo con IVA)</p>
              <p className="text-2xl font-semibold text-text">{formatCop(idle.capital)}</p>
            </div>
            <p className="text-sm text-muted">
              {formatInt(idle.count)} {idle.count === 1 ? 'producto' : 'productos'} · {formatInt(idle.units)} unidades
            </p>
          </div>
          <ul className="min-w-0 divide-y divide-line">
            {idle.items.map((i) => (
              <li key={i.product.id} className="flex items-center justify-between gap-3 py-2">
                <ProductCell product={i.product} />
                <div className="shrink-0 text-right text-sm">
                  <p className="tabular font-semibold">{formatCop(i.capital)}</p>
                  <p className="tabular text-xs text-muted">{formatInt(i.stock)} unid.</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
