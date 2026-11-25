import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { missingPlacement, toUpper, type PlacementRule } from '@maxi/shared';
import { CatalogMultiSelect, CatalogSelect } from '../../components/CatalogSelect';
import { ownMarginProblem, PricingFields } from '../../components/PricingFields';
import { Dialog } from '../../components/Dialog';
import { FiscalBookField } from '../../components/FiscalBookField';
import { useToast } from '../../components/Toast';
import { api } from '../../lib/api';
import { textToFraction } from '../../lib/percent';
import { useCatalogs } from '../../lib/queries';
import type { Product } from '../../lib/types';

interface Props {
  onClose: () => void;
  /** Called with the new product's id (the page opens its detail). */
  onCreated: (id: string) => void;
}

interface Form {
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
  /** ON (default) = the margin comes from the category / the general settings. OFF = the product has its own margin. */
  useGlobal: boolean;
  /** The product's own margin, as typed ("45"). Only used when `useGlobal` is off. */
  margin: string;
  quantity: string;
  stockMin: string;
  targetStock: string;
  fiscalBook: boolean;
}

const EMPTY: Form = {
  categoryId: '',
  brandId: '',
  supplierId: '',
  ref: '',
  application: '',
  positionId: '',
  sideId: '',
  locationIds: [],
  barcode: '',
  costGross: '',
  useGlobal: true,
  margin: '',
  quantity: '0',
  stockMin: '1',
  targetStock: '2',
  fiscalBook: false,
};

/** Whole pesos typed as plain digits (no dots or commas: "300.000" would be ambiguous). */
const pesos = (text: string): number | undefined | typeof NaN => (text.trim() === '' ? undefined : /^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN);
const whole = (text: string): number => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN);

function Field({ id, label, optional, hint, children }: { id: string; label: string; optional?: boolean; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">
        {label} {optional && <span className="font-normal text-muted">(opcional)</span>}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

function problemsOf(f: Form, placement: PlacementRule): string[] {
  const problems: string[] = [];

  if (!f.categoryId) problems.push('la categoría');
  if (!f.brandId) problems.push('la marca');
  problems.push(...missingPlacement(placement, { positionId: f.positionId, sideId: f.sideId }));
  if (!f.ref.trim()) problems.push('la referencia');
  if (!f.application.trim()) problems.push('la aplicación');
  const cost = pesos(f.costGross);
  if (cost === undefined || Number.isNaN(cost)) problems.push('el precio bruto (solo números, sin puntos)');
  if (ownMarginProblem(f.useGlobal, f.margin)) problems.push('la utilidad propia');
  const [quantity, min, target] = [whole(f.quantity), whole(f.stockMin), whole(f.targetStock)];
  if (Number.isNaN(quantity)) problems.push('la cantidad inicial');
  if (Number.isNaN(min) || Number.isNaN(target) || target < min) problems.push('el stock (el objetivo no puede ser menor que el mínimo)');
  return problems;
}

export function ProductFormDialog({ onClose, onCreated }: Props) {
  const [f, setF] = useState<Form>(EMPTY);
  const catalogs = useCatalogs();
  const client = useQueryClient();
  const toast = useToast();
  const locations = (catalogs.data?.locations ?? []).map((l) => ({ id: l.id, name: l.code, isActive: l.isActive }));
  const set = (patch: Partial<Form>) => setF((prev) => ({ ...prev, ...patch }));

  const create = useMutation({
    mutationFn: async (): Promise<Product> => {
      return api.postJson<Product>('/products', {
        categoryId: f.categoryId,
        brandId: f.brandId,
        ...(f.supplierId && { supplierId: f.supplierId }),
        manufacturerRef: f.ref.trim(),
        applicationText: f.application.trim(),
        ...(f.positionId && { positionId: f.positionId }),
        ...(f.sideId && { sideId: f.sideId }),
        ...(f.barcode.trim() && { barcode: f.barcode.trim() }),
        locationIds: f.locationIds,
        costGross: pesos(f.costGross),
        ...(!f.useGlobal && { marginPct: textToFraction(f.margin) }),
        stockMin: whole(f.stockMin),
        targetStock: whole(f.targetStock),
        initialStock: whole(f.quantity),
        fiscalBook: f.fiscalBook,
      });
    },
    onSuccess: (product) => {
      for (const key of ['products', 'catalogs', 'suggestions']) void client.invalidateQueries({ queryKey: [key] });
      toast('success', `Producto creado: ${product.sku}`);
      onClose();
      onCreated(product.id);
    },
  });

  const placement = catalogs.data?.categories.find((c) => c.id === f.categoryId) ?? { requiresPosition: false, requiresSide: false };
  const problems = problemsOf(f, placement);
  const canSubmit = problems.length === 0 && !!catalogs.data && !create.isPending;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit) create.mutate();
  }

  const footer = (
    <>
      <button type="button" className="btn btn-ghost" onClick={onClose}>
        Cancelar
      </button>
      <button type="submit" form="product-form" className="btn btn-primary" disabled={!canSubmit}>
        {create.isPending ? 'Guardando…' : 'Crear producto'}
      </button>
    </>
  );

  return (
    <Dialog title="Nuevo producto" onClose={onClose} footer={footer}>
      <form id="product-form" onSubmit={submit} className="space-y-6" noValidate>
        <fieldset className="space-y-4">
          <legend className="mb-1 text-sm font-semibold uppercase tracking-wide text-muted">Producto</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <CatalogSelect
              id="np-category"
              label="Categoría"
              required
              items={catalogs.data?.categories ?? []}
              value={f.categoryId}
              onChange={(categoryId) => set({ categoryId })}
            />
            <CatalogSelect
              id="np-brand"
              label="Marca"
              required
              items={catalogs.data?.brands ?? []}
              value={f.brandId}
              onChange={(brandId) => set({ brandId })}
            />
            <Field id="np-ref" label="Referencia *">
              <input
                id="np-ref"
                className="input"
                value={f.ref}
                maxLength={60}
                onChange={(e) => set({ ref: toUpper(e.target.value) })}
                placeholder="Código del fabricante"
              />
            </Field>
            <CatalogSelect
              id="np-supplier"
              label="Proveedor"

              items={catalogs.data?.suppliers ?? []}
              value={f.supplierId}
              onChange={(supplierId) => set({ supplierId })}

              emptyLabel="Sin proveedor"
            />
          </div>
          <Field id="np-app" label="Aplicación *" hint="Vehículos a los que aplica (máx. 200 caracteres).">
            <textarea
              id="np-app"
              className="input min-h-20"
              value={f.application}
              maxLength={200}
              onChange={(e) => set({ application: toUpper(e.target.value) })}
              placeholder="Ej. Chevrolet Spark GT 2012-2018"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <CatalogSelect
              id="np-position"
              label="Posición"
              required={placement.requiresPosition}
              items={catalogs.data?.positions ?? []}
              value={f.positionId}
              onChange={(positionId) => set({ positionId })}
              emptyLabel="—"
            />
            <CatalogSelect
              id="np-side"
              label="Lado"
              required={placement.requiresSide}
              items={catalogs.data?.sides ?? []}
              value={f.sideId}
              onChange={(sideId) => set({ sideId })}
              emptyLabel="—"
            />
            <Field id="np-barcode" label="Código de barras" optional>
              <input id="np-barcode" className="input" value={f.barcode} maxLength={64} onChange={(e) => set({ barcode: e.target.value })} />
            </Field>
          </div>
          <CatalogMultiSelect
            id="np-locations"
            label="Ubicación"
            items={locations}
            value={f.locationIds}
            onChange={(locationIds) => set({ locationIds })}
            placeholder="Sin ubicación"
            help="Puedes elegir varias."
          />
          <FiscalBookField id="np-fiscal" checked={f.fiscalBook} onChange={(fiscalBook) => set({ fiscalBook })} />
        </fieldset>

        <fieldset className="space-y-4">
          <legend className="mb-1 text-sm font-semibold uppercase tracking-wide text-muted">Precio</legend>
          <PricingFields
            idPrefix="np"
            costGross={f.costGross}
            onCostGross={(costGross) => set({ costGross })}
            supplierId={f.supplierId}
            categoryId={f.categoryId}
            useGlobal={f.useGlobal}
            onUseGlobal={(useGlobal) => set({ useGlobal })}
            margin={f.margin}
            onMargin={(margin) => set({ margin })}
          />
        </fieldset>

        <fieldset className="space-y-4">
          <legend className="mb-1 text-sm font-semibold uppercase tracking-wide text-muted">Stock</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="np-qty" label="Cantidad inicial" hint="Unidades a ingresar.">
              <input id="np-qty" className="input tabular" inputMode="numeric" value={f.quantity} onChange={(e) => set({ quantity: e.target.value })} />
            </Field>
            <Field id="np-min" label="Stock mínimo" hint="Con menos de esta cantidad: «Stock bajo».">
              <input id="np-min" className="input tabular" inputMode="numeric" value={f.stockMin} onChange={(e) => set({ stockMin: e.target.value })} />
            </Field>
            <Field id="np-target" label="Stock objetivo" hint="Lo que quieres tener; los pedidos sugieren completarlo.">
              <input
                id="np-target"
                className="input tabular"
                inputMode="numeric"
                value={f.targetStock}
                onChange={(e) => set({ targetStock: e.target.value })}
              />
            </Field>
          </div>
        </fieldset>

        {problems.length > 0 && (
          <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-muted" aria-live="polite">
            Falta revisar: {problems.join(', ')}.
          </p>
        )}
        {create.isError && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {create.error.message}
          </p>
        )}
      </form>
    </Dialog>
  );
}
