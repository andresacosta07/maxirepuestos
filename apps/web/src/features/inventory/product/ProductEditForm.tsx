import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { missingPlacement, toUpper } from '@maxi/shared';
import { CatalogMultiSelect, CatalogSelect } from '../../../components/CatalogSelect';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { FiscalBookField } from '../../../components/FiscalBookField';
import { PricingFields } from '../../../components/PricingFields';
import { InfoTip } from '../../../components/InfoTip';
import { useToast } from '../../../components/Toast';
import { fractionToText, textToFraction } from '../../../lib/percent';
import { useCatalogs, useUpdateProduct, type ProductPatch } from '../../../lib/queries';
import type { ProductDetail } from '../../../lib/types';
import { pesosText, productFieldProblems, wholeText } from '../productFormRules';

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
  categoryId: string;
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
    categoryId: p.category.id,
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

  const cost = pesosText(s.costGross);
  const ownMargin = textToFraction(s.margin);
  const categoryChanged = s.categoryId !== init.categoryId;
  // Lo que exige la categoría elegida (la nueva, si se cambió).
  const category = catalogs.data?.categories.find((c) => c.id === s.categoryId) ?? p.category;
  const [confirming, setConfirming] = useState(false);

  const problems = useMemo(() => {
    const list = productFieldProblems(s);
    if (!s.categoryId) list.push('la categoría');
    // La posición y el lado se exigen al editar solo si se tocan o si cambia la categoría (para no bloquear productos viejos).
    if (categoryChanged || s.positionId !== init.positionId || s.sideId !== init.sideId) list.push(...missingPlacement(category, s));
    return list;
  }, [s, init.positionId, init.sideId, category, categoryChanged]);

  const dirty = JSON.stringify(s) !== JSON.stringify(init);
  const canSave = dirty && problems.length === 0 && !!catalogs.data;

  const save = useMutation({
    mutationFn: async () => {
      const data = catalogs.data;
      if (!data) throw new Error('Los catálogos aún no cargan');
      const patch: ProductPatch = {};
      if (categoryChanged) patch.categoryId = s.categoryId;
      if (s.brandId !== init.brandId) patch.brandId = s.brandId;
      if (s.supplierId !== init.supplierId) patch.supplierId = s.supplierId || null;
      if (s.ref.trim() !== init.ref.trim()) patch.manufacturerRef = s.ref.trim();
      if (s.application.trim() !== init.application.trim()) patch.applicationText = s.application.trim();
      if (s.positionId !== init.positionId) patch.positionId = s.positionId || null;
      if (s.sideId !== init.sideId) patch.sideId = s.sideId || null;
      if (s.barcode !== init.barcode) patch.barcode = s.barcode.trim() || null;
      if (sameIds(s.locationIds, init.locationIds) === false) patch.locationIds = s.locationIds;
      if (s.costGross !== init.costGross) patch.costGross = typeof cost === 'number' ? cost : null;
      if (s.stockMin !== init.stockMin) patch.stockMin = wholeText(s.stockMin);
      if (s.targetStock !== init.targetStock) patch.targetStock = wholeText(s.targetStock);
      if (s.fiscalBook !== init.fiscalBook) patch.fiscalBook = s.fiscalBook;
      if (s.useGlobal !== init.useGlobal || s.margin !== init.margin) patch.marginPct = s.useGlobal ? null : (ownMargin as number);
      return update.mutateAsync({ id: p.id, patch });
    },
    onSuccess: (saved) => {
      setConfirming(false);
      toast('success', categoryChanged ? `Cambios guardados. SKU nuevo: ${saved.sku}` : 'Cambios guardados');
      onSaved();
    },
  });

  useEffect(() => onStatus({ dirty, canSave, saving: save.isPending }), [dirty, canSave, save.isPending, onStatus]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSave || save.isPending) return;
    // Cambiar la categoría cambia el SKU: se confirma antes de guardar.
    if (categoryChanged) setConfirming(true);
    else save.mutate();
  }

  const newPrefix = catalogs.data?.categories.find((c) => c.id === s.categoryId)?.skuPrefix ?? '';

  return (
    <form id={formId} onSubmit={submit} className="grid gap-8 lg:grid-cols-2" noValidate>
      {confirming && (
        <ConfirmDialog
          title="¿Cambiar la categoría?"
          confirmLabel="Sí, cambiar categoría"
          tone="ok"
          pending={save.isPending}
          error={save.isError ? save.error.message : null}
          onConfirm={() => save.mutate()}
          onClose={() => setConfirming(false)}
        >
          <p>
            El producto pasa de <strong>{p.category.name}</strong> a <strong>{category.name}</strong>.
          </p>
          <p>
            Tendrá un <strong>SKU nuevo</strong> ({newPrefix}-…, con el consecutivo de {category.name}). El SKU actual{' '}
            <span className="font-mono">{p.sku}</span> deja de usarse: lo que ya lo tiene (pedidos enviados, etiquetas, archivos) queda así.
          </p>
          <p>Las ventas, movimientos y pedidos del producto se conservan. Si sigue la configuración global, su utilidad pasa a ser la de la nueva categoría.</p>
        </ConfirmDialog>
      )}
      <div className="space-y-6">
        <Panel title="Datos del producto">
          <CatalogSelect
            id="pe-category"
            label="Categoría"
            required
            items={catalogs.data?.categories ?? []}
            value={s.categoryId}
            onChange={(categoryId) => set({ categoryId })}
          />
          {categoryChanged && (
            <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm">
              Al guardar, el producto tendrá un <strong>SKU nuevo</strong> de {category.name} ({newPrefix}-…) y <span className="font-mono">{p.sku}</span>{' '}
              dejará de usarse.
            </p>
          )}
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
              required={category.requiresPosition}
              items={catalogs.data?.positions ?? []}
              value={s.positionId}
              onChange={(positionId) => set({ positionId })}
              emptyLabel="—"
            />
            <CatalogSelect
              id="pe-side"
              label="Lado"
              required={category.requiresSide}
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
            categoryId={s.categoryId}
            useGlobal={s.useGlobal}
            onUseGlobal={(useGlobal) => set({ useGlobal })}
            margin={s.margin}
            onMargin={(margin) => set({ margin })}
            currentPrice={p.salePrice}
          />
        </Panel>

        {s.costGross !== init.costGross && p.stockOnHand > 0 && (
          <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm">
            Cambiar el precio bruto aquí <strong>corrige el costo</strong> de las {p.stockOnHand} unidades en stock. Si llegó mercancía con otro precio,
            regístrala al recibir el pedido (o con una entrada en «Stock y movimientos»): así las unidades viejas conservan su costo.
          </p>
        )}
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
