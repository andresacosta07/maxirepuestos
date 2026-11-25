import { useMemo, type ReactNode } from 'react';
import { MARGIN_SOURCE_LABELS, PricingError, ROUNDING_RULE_LABELS, calculatePrice, formatCop, resolvePricing } from '@maxi/shared';
import { formatPct } from '../lib/format';
import { MAX_MARGIN, textToFraction } from '../lib/percent';
import { useCatalogs, useRules } from '../lib/queries';
import { InfoTip } from './InfoTip';
import { MoneyInput } from './MoneyInput';

/** Is the typed own margin usable? (empty counts as missing). */
export function ownMarginProblem(useGlobal: boolean, margin: string): boolean {
  if (useGlobal) return false;
  const value = textToFraction(margin);
  return value === undefined || Number.isNaN(value) || value > MAX_MARGIN;
}

interface Props {
  idPrefix: string;
  costGross: string;
  onCostGross: (digits: string) => void;
  supplierId: string;
  categoryId: string;
  useGlobal: boolean;
  onUseGlobal: (value: boolean) => void;
  /** The own margin as typed ("45"). */
  margin: string;
  onMargin: (text: string) => void;
  /** The saved sale price (shown as "hoy" when it differs from the new one). */
  currentPrice?: number;
}

function Field({ id, label, tip, children }: { id: string; label: string; tip?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 flex items-center text-sm font-semibold">
        {label}
        {tip}
      </label>
      {children}
    </div>
  );
}

function ReadOnly({ label, value, note, tip }: { label: string; value: string; note: string; tip: 'discount' | 'iva' | 'rounding' }) {
  return (
    <div>
      <dt className="flex items-center text-xs text-muted">
        {label}
        <InfoTip term={tip} label={label.toLowerCase()} />
      </dt>
      <dd className="text-sm font-semibold">{value}</dd>
      <dd className="text-[11px] font-semibold text-accent">{note}</dd>
    </div>
  );
}

/**
 * The price block of a product (create and edit): gross price in pesos, the values that come from the settings
 * (discount: supplier; VAT and rounding: general), the "use global configuration" switch, and the resulting price.
 */
export function PricingFields({ idPrefix, costGross, onCostGross, supplierId, categoryId, useGlobal, onUseGlobal, margin, onMargin, currentPrice }: Props) {
  const rules = useRules();
  const catalogs = useCatalogs();
  const cost = costGross === '' ? undefined : Number(costGross);
  const ownMargin = textToFraction(margin);
  const supplier = catalogs.data?.suppliers.find((s) => s.id === supplierId);
  const category = catalogs.data?.categories.find((c) => c.id === categoryId);

  const resolved = useMemo(() => {
    const config = rules.data;
    if (!config?.general) return null;
    return resolvePricing({
      ownMarginPct: useGlobal ? null : typeof ownMargin === 'number' && !Number.isNaN(ownMargin) ? ownMargin : null,
      categoryMarginPct: config.categories.find((c) => c.categoryId === categoryId)?.marginPct,
      supplierDiscountPct: supplierId ? config.suppliers.find((x) => x.supplierId === supplierId)?.discountPct : undefined,
      general: config.general,
    });
  }, [rules.data, categoryId, supplierId, useGlobal, ownMargin]);

  const preview = useMemo(() => {
    if (!resolved || cost === undefined) return null;
    try {
      const breakdown = calculatePrice({ costGross: cost, ...resolved });
      return { salePrice: breakdown.salePrice, profit: breakdown.profitAmount, error: null as string | null };
    } catch (error) {
      return { salePrice: null, profit: null, error: error instanceof PricingError ? error.message : 'No se puede calcular' };
    }
  }, [resolved, cost]);

  const marginSource = resolved
    ? resolved.marginSource === 'CATEGORY' && category
      ? `${MARGIN_SOURCE_LABELS.CATEGORY}: ${category.name}`
      : MARGIN_SOURCE_LABELS[resolved.marginSource]
    : '';

  return (
    <>
      <Field id={`${idPrefix}-cost`} label="Precio bruto" tip={<InfoTip term="costGross" label="el precio bruto" />}>
        <MoneyInput id={`${idPrefix}-cost`} className="sm:max-w-xs" value={costGross} onChange={onCostGross} />
        <p className="mt-1 text-xs text-muted">Escribe solo números, sin puntos ni comas: el campo pone el $ y los separadores.</p>
      </Field>

      <dl className="grid grid-cols-3 gap-4 rounded-xl border border-line p-4">
        {resolved ? (
          <>
            <ReadOnly
              label="Descuento"
              tip="discount"
              value={formatPct(resolved.discountPct)}
              note={resolved.discountPct > 0 && supplier ? `Proveedor: ${supplier.name}` : 'Sin descuento'}
            />
            <ReadOnly label="IVA" tip="iva" value={formatPct(resolved.ivaPct)} note="Configuración general" />
            <ReadOnly label="Redondeo" tip="rounding" value={ROUNDING_RULE_LABELS[resolved.roundingRule]} note="Configuración general" />
          </>
        ) : (
          <div className="skeleton col-span-3 h-10" />
        )}
      </dl>

      <div className="rounded-xl border border-line p-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="flex items-center text-sm font-semibold" id={`${idPrefix}-global-label`}>
              Usar configuración global <InfoTip term="globalToggle" label="usar configuración global" />
            </p>
            <p className="mt-1 text-xs text-muted">
              {useGlobal
                ? 'La utilidad es la de la categoría (o la general) y cambia cuando esa configuración cambia.'
                : 'Este producto tiene su propia utilidad. Ninguna configuración la modifica.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={useGlobal}
            aria-labelledby={`${idPrefix}-global-label`}
            onClick={() => onUseGlobal(!useGlobal)}
            className={`relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition-colors ${useGlobal ? 'bg-ok' : 'bg-line'}`}
          >
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${useGlobal ? 'left-6' : 'left-1'}`} />
            <span className="sr-only">{useGlobal ? 'Activado' : 'Desactivado'}</span>
          </button>
        </div>

        <div className="mt-4">
          {useGlobal ? (
            resolved ? (
              <p className="text-sm">
                Utilidad: <strong>{formatPct(resolved.marginPct)}</strong> <span className="text-[11px] font-semibold text-accent">{marginSource}</span>
                {!categoryId && <span className="block text-xs text-muted">Elige la categoría para ver la utilidad que le corresponde.</span>}
              </p>
            ) : (
              <div className="skeleton h-6 w-40" />
            )
          ) : (
            <div className="sm:max-w-[12rem]">
              <Field id={`${idPrefix}-margin`} label="Utilidad propia (%)" tip={<InfoTip term="margin" label="la utilidad" />}>
                <input
                  id={`${idPrefix}-margin`}
                  className="input tabular"
                  inputMode="decimal"
                  value={margin}
                  placeholder="Ej. 45"
                  onChange={(e) => onMargin(e.target.value)}
                  aria-invalid={ownMargin !== undefined && Number.isNaN(ownMargin)}
                />
              </Field>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-xl bg-accent-soft px-4 py-3" aria-live="polite">
        <p className="text-xs text-muted">Con estos valores el precio de venta será</p>
        {preview?.salePrice != null ? (
          <p className="flex flex-wrap items-baseline gap-x-3">
            <span className="tabular text-2xl font-semibold">{formatCop(preview.salePrice)}</span>
            {preview.profit != null && <span className="tabular text-sm text-muted">ganancia {formatCop(preview.profit)} por unidad</span>}
            {currentPrice !== undefined && preview.salePrice !== currentPrice && <span className="text-xs text-muted">(hoy: {formatCop(currentPrice)})</span>}
          </p>
        ) : (
          <p className="text-sm text-muted">{preview?.error ?? 'Completa el precio bruto para ver el precio.'}</p>
        )}
      </div>
    </>
  );
}
