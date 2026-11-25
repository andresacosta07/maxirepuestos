import type { ReactNode } from 'react';
import { MARGIN_SOURCE_LABELS, ROUNDING_RULE_LABELS, formatCop, formatOrderCode, type MarginSource } from '@maxi/shared';
import { InfoTip } from '../../../components/InfoTip';
import { TruckIcon } from '../../../components/Icons';
import type { GlossaryKey } from '../../../lib/glossary';
import { dash, formatInt, formatPct } from '../../../lib/format';
import type { ProductDetail } from '../../../lib/types';
import { StockBadge } from '../StockBadge';

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">{children}</h3>;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

function PriceRow({ label, tip, value, origin, strong }: { label: string; tip: GlossaryKey; value: ReactNode; origin?: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line/70 py-1.5 last:border-0">
      <dt className="flex items-center text-sm text-muted">
        {label}
        <InfoTip term={tip} label={label.toLowerCase()} />
        {origin && <span className="ml-2 rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-accent">{origin}</span>}
      </dt>
      <dd className={`tabular text-right ${strong ? 'text-base font-semibold' : 'text-sm font-medium'}`}>{value}</dd>
    </div>
  );
}

const money = (value: number | null): string => (value === null ? '—' : formatCop(value));

/** Where the margin comes from, in words ("De la categoría Amortiguadores"). */
function marginOrigin(p: ProductDetail, source: MarginSource): string {
  return source === 'CATEGORY' ? `${MARGIN_SOURCE_LABELS.CATEGORY}: ${p.category.name}` : MARGIN_SOURCE_LABELS[source];
}

function PriceBreakdown({ p }: { p: ProductDetail }) {
  const { values, error } = p.pricingResolved;
  return (
    <div>
      <div className="mb-3 rounded-xl bg-accent-soft px-4 py-3">
        <p className="flex items-center text-sm text-muted">
          Precio de venta <InfoTip term="salePrice" label="el precio de venta" />
        </p>
        <p className="tabular text-3xl font-semibold leading-tight">{formatCop(p.salePrice)}</p>
      </div>
      {error && <p className="mb-3 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">{error}</p>}
      <dl>
        <PriceRow label="Precio bruto" tip="costGross" value={money(p.costGross)} />
        {values && (
          <PriceRow
            label="Descuento"
            tip="discount"
            value={formatPct(values.discountPct)}
            origin={values.discountPct > 0 && p.supplier ? `Proveedor: ${p.supplier.name}` : 'Sin descuento'}
          />
        )}
        <PriceRow label="Precio neto" tip="costNet" value={money(p.costNet)} />
        {values && <PriceRow label="IVA" tip="iva" value={formatPct(values.ivaPct)} origin="Configuración general" />}
        <PriceRow label="Costo con IVA" tip="costWithIva" value={money(p.costWithIva)} />
        {values && <PriceRow label="Utilidad" tip="marginSource" value={formatPct(values.marginPct)} origin={marginOrigin(p, values.marginSource)} />}
        {values && <PriceRow label="Redondeo" tip="rounding" value={ROUNDING_RULE_LABELS[values.roundingRule]} origin="Configuración general" />}
        <PriceRow label="Ganancia por unidad" tip="profit" value={money(p.profitAmount)} strong />
      </dl>
    </div>
  );
}
/** Everything about the product on one screen: data, stock and the price explained. */
export function ProductSummary({ p }: { p: ProductDetail }) {
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div className="space-y-6">
        <section>
          <Heading>Producto</Heading>
          <p className="mb-3 text-sm leading-relaxed">{p.applicationText}</p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Fact label="SKU">
              <span className="font-mono">{p.sku}</span>
            </Fact>
            <Fact label="Categoría">{p.category.name}</Fact>
            <Fact label="Proveedor">{p.supplier ? p.supplier.name : <span className="text-muted">Sin proveedor</span>}</Fact>
            <Fact label="Ubicación">{dash(p.locations.map((l) => l.code).join(', '))}</Fact>
            <Fact label="Posición">{[p.position?.name, p.side?.name].filter(Boolean).join(' · ') || '—'}</Fact>
            <Fact label="Código de barras">{dash(p.barcode)}</Fact>
            <Fact label="Libro fiscal">
              {p.fiscalBook ? <span className="badge bg-ok-soft text-ok">Sí va</span> : <span className="badge bg-surface-2 text-muted">No va</span>}
            </Fact>
          </dl>
        </section>

        <section>
          <Heading>Stock</Heading>
          <div className="flex flex-wrap items-center gap-3">
            <p className="tabular text-3xl font-semibold">{formatInt(p.stockOnHand)}</p>
            <StockBadge status={p.stockStatus} shortfall={p.shortfall} onOrder={p.onOrder} />
          </div>
          <p className="mt-2 flex flex-wrap items-center text-sm text-muted">
            Mínimo {formatInt(p.stockMin)} <InfoTip term="stockMin" label="el stock mínimo" />
            <span className="mx-2">·</span>
            Objetivo {formatInt(p.targetStock)} <InfoTip term="targetStock" label="el stock objetivo" />
            {p.shortfall > 0 && <span className="ml-2">· Faltan {formatInt(p.shortfall)}</span>}
          </p>
          {p.openOrders.length > 0 && (
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-accent-soft px-3 py-2 text-sm">
              <span className="mt-0.5 text-accent">
                <TruckIcon size={16} />
              </span>
              <span>
                Pedido en camino: {p.openOrders.map((o) => `${formatOrderCode(o.number)} (llegan ${o.pending})`).join(', ')}. Al registrar una{' '}
                <strong>Entrada</strong> el sistema lo detecta solo.
              </span>
            </p>
          )}
        </section>
      </div>

      <section>
        <Heading>Precio explicado</Heading>
        <PriceBreakdown p={p} />
      </section>
    </div>
  );
}
