import { useState, type ReactNode } from 'react';
import { LoadError } from '../../components/LoadError';
import { useQuery } from '@tanstack/react-query';
import { ROUNDING_RULE_LABELS, calculatePrice, formatCop } from '@maxi/shared';
import { InfoTip } from '../../components/InfoTip';
import { api } from '../../lib/api';
import { formatDateTime, formatInt, formatPct } from '../../lib/format';
import { useOwnPricingCount, useRules, useStalePrices } from '../../lib/queries';
import type { GeneralSettings } from '../../lib/types';
import { ChangeDialog } from './ChangeDialog';
import { GeneralDialog } from './ValueDialogs';
import { UseSettingsDialog } from './UseSettingsDialog';

const EXAMPLE_COST = 300_000;

function Step({ n, title, detail, value }: { n: number; title: string; detail: string; value: string }) {
  return (
    <li className="flex items-center gap-3 rounded-xl bg-surface-2 px-4 py-3">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold text-white" aria-hidden="true">
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-muted">{detail}</p>
      </div>
      <p className="tabular text-base font-semibold">{value}</p>
    </li>
  );
}

/** The single pricing rule explained with the current numbers. */
function FormulaCard({ general }: { general: GeneralSettings }) {
  const result = calculatePrice({
    costGross: EXAMPLE_COST,
    discountPct: 0,
    ivaPct: general.ivaPct,
    marginPct: general.marginPct,
    roundingRule: general.roundingRule,
  });
  const withProfit = Math.round(result.costWithIva * (1 + general.marginPct));
  return (
    <section className="card p-5" data-tour="settings-formula">
      <h2 className="mb-1 flex items-center text-lg font-semibold">
        ¿Cómo se calcula el precio de venta? <InfoTip term="salePrice" label="el precio de venta" />
      </h2>
      <p className="mb-4 text-sm text-muted">
        Hay una sola regla para todos los productos. Ejemplo con un producto que cuesta {formatCop(EXAMPLE_COST)} y sin descuento de proveedor:
      </p>
      <ol className="grid gap-2 lg:grid-cols-2">
        <Step n={1} title="Precio bruto" detail="El costo de la lista de tu proveedor" value={formatCop(EXAMPLE_COST)} />
        <Step n={2} title="Descuento del proveedor" detail="Se define por proveedor (aquí: 0 %). Da el precio neto" value={formatCop(result.costNet)} />
        <Step n={3} title={`+ IVA ${formatPct(general.ivaPct)}`} detail="Un solo IVA para todos. Da el costo con IVA" value={formatCop(result.costWithIva)} />
        <Step
          n={4}
          title={`+ Utilidad ${formatPct(general.marginPct)}`}
          detail="La del producto, la de su categoría o la general"
          value={formatCop(withProfit)}
        />
        <Step n={5} title="Redondeo" detail={ROUNDING_RULE_LABELS[general.roundingRule]} value={formatCop(result.salePrice)} />
      </ol>
    </section>
  );
}

function GeneralCard({ general }: { general: GeneralSettings }) {
  const [open, setOpen] = useState(false);
  const item = (label: string, value: ReactNode, tip: 'iva' | 'generalMargin' | 'rounding') => (
    <div>
      <dt className="flex items-center text-sm text-muted">
        {label} <InfoTip term={tip} label={label.toLowerCase()} />
      </dt>
      <dd className="text-xl font-semibold">{value}</dd>
    </div>
  );
  return (
    <section className="card p-5" data-tour="settings-general">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Valores generales</h2>
        <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
          Editar valores generales
        </button>
      </div>
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {item('IVA', formatPct(general.ivaPct), 'iva')}
        {item('Utilidad general', formatPct(general.marginPct), 'generalMargin')}
        {item('Redondeo', ROUNDING_RULE_LABELS[general.roundingRule], 'rounding')}
      </dl>
      {open && <GeneralDialog current={general} onClose={() => setOpen(false)} />}
    </section>
  );
}

/** Prices stored before a configuration change that no longer match the current configuration. */
function StalePricesCard() {
  const stale = useStalePrices();
  const [open, setOpen] = useState(false);
  const count = stale.data?.priceChangedCount ?? 0;
  if (count === 0) return null;
  return (
    <section className="card flex flex-wrap items-center justify-between gap-4 border-warn/40 p-5">
      <div className="max-w-2xl">
        <h2 className="text-lg font-semibold">{formatInt(count)} productos tienen un precio desactualizado</h2>
        <p className="text-sm text-muted">
          Su precio guardado no coincide con lo que da la configuración actual (por ejemplo, después de cambiar la fórmula o de definir el descuento de un
          proveedor). Revisa los precios nuevos antes de confirmar.
        </p>
      </div>
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
        Revisar y recalcular precios
      </button>
      {open && (
        <ChangeDialog
          title="Recalcular todos los precios"
          onClose={() => setOpen(false)}
          change={{ type: 'RECALCULATE' }}
          note="Cada producto se recalcula con su precio bruto, el descuento de su proveedor, el IVA, su utilidad y el redondeo actuales."
        />
      )}
    </section>
  );
}

/** How many products ignore the category/general margin because they have their own, and the way to change that. */
function OwnMarginCard() {
  const own = useOwnPricingCount();
  const [open, setOpen] = useState(false);
  if (own.data === undefined || own.data === 0) return null;
  return (
    <section className="card flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="max-w-2xl">
        <h2 className="text-lg font-semibold">{formatInt(own.data)} productos tienen utilidad propia</h2>
        <p className="text-sm text-muted">
          Esos productos no siguen la utilidad de su categoría ni la general. Si quieres que la sigan, puedes pasarlos a la configuración (verás los precios
          nuevos antes de confirmar).
        </p>
      </div>
      <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>
        Hacer que usen la configuración
      </button>
      {open && <UseSettingsDialog onClose={() => setOpen(false)} />}
    </section>
  );
}

interface BatchRow {
  batchId: string;
  source: string;
  createdAt: string;
  user: string;
  productsChanged: number;
}

function RecentChanges() {
  const batches = useQuery({ queryKey: ['price-history', 'batches'], queryFn: () => api.get<BatchRow[]>('/pricing/history') });
  const rows = (batches.data ?? []).filter((b) => b.source === 'RULE_CHANGE' || b.source === 'BULK_EDIT').slice(0, 5);
  if (rows.length === 0) return null;
  return (
    <section className="card p-5">
      <h2 className="mb-3 text-lg font-semibold">Cambios recientes de configuración</h2>
      <ul className="space-y-1 text-sm">
        {rows.map((b) => (
          <li key={b.batchId} className="flex flex-wrap justify-between gap-2">
            <span>
              {formatDateTime(b.createdAt)} · {b.user}
            </span>
            <span className="text-muted">{formatInt(b.productsChanged)} productos con precio nuevo</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PricingTab() {
  const rules = useRules();
  const general = rules.data?.general;
  if (rules.isError) return <LoadError what="la configuración de precios" error={rules.error} onRetry={() => void rules.refetch()} />;
  return (
    <div className="space-y-6">
      {general ? <FormulaCard general={general} /> : <div className="skeleton h-48 w-full" />}
      {general ? <GeneralCard general={general} /> : <div className="skeleton h-24 w-full" />}
      <p className="text-sm text-muted">
        El <strong className="text-text">descuento</strong> se configura en la pestaña «Proveedores» y la{' '}
        <strong className="text-text">utilidad por categoría</strong> en «Categorías».
      </p>
      <StalePricesCard />
      <OwnMarginCard />
      <RecentChanges />
    </div>
  );
}
