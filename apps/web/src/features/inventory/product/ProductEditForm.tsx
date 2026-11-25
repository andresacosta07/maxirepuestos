import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { missingPlacement, toUpper } from '@maxi/shared';
import { CatalogMultiSelect, CatalogSelect } from '../../../components/CatalogSelect';
import { FiscalBookField } from '../../../components/FiscalBookField';
import { PricingFields } from '../../../components/PricingFields';
import { InfoTip } from '../../../components/InfoTip';
import { useToast } from '../../../components/Toast';
import { MAX_MARGIN, fractionToText, textToFraction } from '../../../lib/percent';
import { useCatalogs, useUpdateProduct, type ProductPatch } from '../../../lib/queries';
import type { ProductDetail } from '../../../lib/types';

export interface EditStatus {
  dirty: boolean;
  canSave: boolean;
  saving: boolean;
}

interface Props {
  p: ProductDetail;
  formId: string;
  onStatus: (status: EditStatus) => void;
  onSaved: () => void;
}

interface State {
  brandId: string;
  supplierId: string;
  ref: string;
  application: string;
  positionId: string;
  sideId: string;
  locationIds: string[];
  barcode: string;
  costGross: string;
  stockMin: string;
  targetStock: string;
  /** ON = the margin is the category's (or the general one). OFF = the product has its own margin. */
  useGlobal: boolean;
  /** The product's own margin, as typed ("45"). Only used when `useGlobal` is off. */
  margin: string;
  fiscalBook: boolean;
}

function initialState(p: ProductDetail): State {
  const effective = p.pricingResolved.values?.marginPct ?? null;
  return {
    brandId: p.brand.id,
    supplierId: p.supplier?.id ?? '',
    ref: p.manufacturerRef,
    application: p.applicationText,
    positionId: p.position?.id ?? '',
    sideId: p.side?.id ?? '',
    locationIds: p.locations.map((l) => l.id),
    barcode: p.barcode ?? '',
    costGross: p.costGross === null ? '' : String(p.costGross),
    stockMin: String(p.stockMin),
    targetStock: String(p.targetStock),
    useGlobal: p.ownMarginPct === null,
    margin: fractionToText(p.ownMarginPct ?? effective),
    fiscalBook: p.fiscalBook,
  };
}

const sameIds = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && [...a].sort().join() === [...b].sort().join();
const digits = (text: string): number | undefined => (text.trim() === '' ? undefined : /^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN);
const whole = (text: string): number => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN);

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

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">{title}</legend>
      {children}
    </fieldset>
  );
}

export function ProductEditForm({ p, formId, onStatus, onSaved }: Props) {
  const init = useMemo(() => initialState(p), [p]);
  const [s, setS] = useState<State>(init);
  const set = (patch: Partial<State>) => setS((prev) => ({ ...prev, ...patch }));

  const catalogs = useCatalogs();
  const locations = (catalogs.data?.locations ?? []).map((l) => ({ id: l.id, name: l.code, isActive: l.isActive }));
  const update = useUpdateProduct();
  const toast = useToast();

  const cost = digits(s.costGross);
  const ownMargin = textToFraction(s.margin);

  const problems = useMemo(() => {
    const list: string[] = [];
    if (!s.brandId) list.push('la marca');
    if (s.positionId !== init.positionId || s.sideId !== init.sideId) list.push(...missingPlacement(p.category, s));
    if (!s.ref.trim()) list.push('la referencia');
    if (!s.application.trim()) list.push('la aplicación');
    if (cost === undefined || Number.isNaN(cost)) list.push('el precio bruto (solo números)');
    const [min, target] = [whole(s.stockMin), whole(s.targetStock)];
    if (Number.isNaN(min) || Number.isNaN(target) || target < min) list.push('el stock (el objetivo no puede ser menor que el mínimo)');
    if (!s.useGlobal && (ownMargin === undefined || Number.isNaN(ownMargin) || ownMargin > MAX_MARGIN)) list.push('la utilidad propia');
    return list;
  }, [s, init.positionId, init.sideId, p.category, cost, ownMargin]);

  const dirty = JSON.stringify(s) !== JSON.stringify(init);
  const canSave = dirty && problems.length === 0 && !!catalogs.data;

  const save = useMutation({
    mutationFn: async () => {
      const data = catalogs.data;
      if (!data) throw new Error('Los catálogos aún no cargan');
      const patch: ProductPatch = {};
      if (s.brandId !== init.brandId) patch.brandId = s.brandId;
      if (s.supplierId !== init.supplierId) patch.supplierId = s.supplierId || null;
      if (s.ref.trim() !== init.ref.trim()) patch.manufacturerRef = s.ref.trim();
      if (s.application.trim() !== init.application.trim()) patch.applicationText = s.application.trim();
      if (s.positionId !== init.positionId) patch.positionId = s.positionId || null;
      if (s.sideId !== init.sideId) patch.sideId = s.sideId || null;
      if (s.barcode !== init.barcode) patch.barcode = s.barcode.trim() || null;
      if (sameIds(s.locationIds, init.locationIds) === false) patch.locationIds = s.locationIds;
      if (s.costGross !== init.costGross) patch.costGross = typeof cost === 'number' ? cost : null;
      if (s.stockMin !== init.stockMin) patch.stockMin = whole(s.stockMin);
      if (s.targetStock !== init.targetStock) patch.targetStock = whole(s.targetStock);
      if (s.fiscalBook !== init.fiscalBook) patch.fiscalBook = s.fiscalBook;
      if (s.useGlobal !== init.useGlobal || s.margin !== init.margin) patch.marginPct = s.useGlobal ? null : (ownMargin as number);
      return update.mutateAsync({ id: p.id, patch });
    },
    onSuccess: () => {
      toast('success', 'Cambios guardados');
      onSaved();
    },
  });

  useEffect(() => onStatus({ dirty, canSave, saving: save.isPending }), [dirty, canSave, save.isPending, onStatus]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (canSave && !save.isPending) save.mutate();
  }

  return (
    <form id={formId} onSubmit={submit} className="grid gap-8 lg:grid-cols-2" noValidate>
      <div className="space-y-6">
        <Panel title="Datos del producto">
          <div className="grid gap-4 sm:grid-cols-2">
            <CatalogSelect
              id="pe-brand"
              label="Marca"
              required
              items={catalogs.data?.brands ?? []}
              value={s.brandId}
              onChange={(brandId) => set({ brandId })}
            />
            <Field id="pe-ref" label="Referencia *">
              <input id="pe-ref" className="input" value={s.ref} maxLength={60} onChange={(e) => set({ ref: toUpper(e.target.value) })} />
            </Field>
          </div>
          <CatalogSelect
            id="pe-supplier"
            label="Proveedor"
            items={catalogs.data?.suppliers ?? []}
            value={s.supplierId}
            onChange={(supplierId) => set({ supplierId })}
            emptyLabel="Sin proveedor"
          />
          <Field id="pe-app" label="Aplicación *">
            <textarea
              id="pe-app"
              className="input min-h-16"
              rows={2}
              value={s.application}
              maxLength={200}
              onChange={(e) => set({ application: toUpper(e.target.value) })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <CatalogSelect
              id="pe-position"
              label="Posición"
              required={p.category.requiresPosition}
              items={catalogs.data?.positions ?? []}
              value={s.positionId}
              onChange={(positionId) => set({ positionId })}
              emptyLabel="—"
            />
            <CatalogSelect
              id="pe-side"
              label="Lado"
              required={p.category.requiresSide}
              items={catalogs.data?.sides ?? []}
              value={s.sideId}
              onChange={(sideId) => set({ sideId })}
              emptyLabel="—"
            />
            <Field id="pe-barcode" label="Código de barras">
              <input id="pe-barcode" className="input" value={s.barcode} maxLength={64} onChange={(e) => set({ barcode: e.target.value })} />
            </Field>
          </div>
          <CatalogMultiSelect
            id="pe-locations"
            label="Ubicación"
            items={locations}
            value={s.locationIds}
            onChange={(locationIds) => set({ locationIds })}
            placeholder="Sin ubicación"
          />
          <FiscalBookField id="pe-fiscal" checked={s.fiscalBook} onChange={(fiscalBook) => set({ fiscalBook })} />
        </Panel>

        <Panel title="Niveles de stock">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="pe-min" label="Stock mínimo" tip={<InfoTip term="stockMin" label="el stock mínimo" />}>
              <input id="pe-min" className="input tabular" inputMode="numeric" value={s.stockMin} onChange={(e) => set({ stockMin: e.target.value })} />
            </Field>
            <Field id="pe-target" label="Stock objetivo" tip={<InfoTip term="targetStock" label="el stock objetivo" />}>
              <input
                id="pe-target"
                className="input tabular"
                inputMode="numeric"
                value={s.targetStock}
                onChange={(e) => set({ targetStock: e.target.value })}
              />
            </Field>
          </div>
        </Panel>
      </div>

      <div className="space-y-6">
        <Panel title="Precio">
          <PricingFields
            idPrefix="pe"
            costGross={s.costGross}
            onCostGross={(costGross) => set({ costGross })}
            supplierId={s.supplierId}
            categoryId={p.category.id}
            useGlobal={s.useGlobal}
            onUseGlobal={(useGlobal) => set({ useGlobal })}
            margin={s.margin}
            onMargin={(margin) => set({ margin })}
            currentPrice={p.salePrice}
          />
        </Panel>

        {problems.length > 0 && dirty && <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-muted">Falta revisar: {problems.join(', ')}.</p>}
        {save.isError && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {save.error.message}
          </p>
        )}
      </div>
    </form>
  );
}
