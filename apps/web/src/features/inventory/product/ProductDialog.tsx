import { useCallback, useState } from 'react';
import { Dialog } from '../../../components/Dialog';
import { Tabs, type TabItem } from '../../../components/Tabs';
import { useToast } from '../../../components/Toast';
import { useProductDetail, useUpdateProduct } from '../../../lib/queries';
import type { ProductDetail } from '../../../lib/types';
import { ProductEditForm, type EditStatus } from './ProductEditForm';
import { ProductMovements } from './ProductMovements';
import { ProductPriceHistory } from './ProductPriceHistory';
import { ProductSummary } from './ProductSummary';

type TabId = 'summary' | 'edit' | 'movements' | 'prices';

const TABS: readonly TabItem[] = [
  { id: 'summary', label: 'Resumen' },
  { id: 'edit', label: 'Editar' },
  { id: 'movements', label: 'Stock y movimientos' },
  { id: 'prices', label: 'Historial de precios' },
];

const FORM_ID = 'product-edit-form';
const IDLE: EditStatus = { dirty: false, canSave: false, saving: false };

/** Switching availability: a deactivated product keeps its history but leaves the inventory and the orders. */
function ActiveToggle({ p }: { p: ProductDetail }) {
  const [confirming, setConfirming] = useState(false);
  const update = useUpdateProduct();
  const toast = useToast();

  const change = (isActive: boolean) =>
    update.mutate(
      { id: p.id, patch: { isActive } },
      {
        onSuccess: () => {
          setConfirming(false);
          toast('success', isActive ? 'Producto reactivado' : 'Producto desactivado');
        },
      },
    );

  if (!p.isActive) {
    return (
      <button type="button" className="btn btn-secondary" onClick={() => change(true)} disabled={update.isPending}>
        Reactivar producto
      </button>
    );
  }
  if (!confirming) {
    return (
      <button type="button" className="btn btn-ghost !text-danger" onClick={() => setConfirming(true)}>
        Desactivar producto
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="max-w-sm text-sm">
        ¿Desactivar? Dejará de aparecer en el inventario y en los pedidos (conserva su historial; puedes reactivarlo).
        {p.openOrders.length > 0 && <strong className="text-warn"> Ojo: tiene un pedido en camino.</strong>}
      </span>
      <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)}>
        No
      </button>
      <button type="button" className="btn btn-secondary !border-danger !text-danger" onClick={() => change(false)} disabled={update.isPending}>
        Sí, desactivar
      </button>
    </div>
  );
}

export function ProductDialog({ productId, onClose }: { productId: string; onClose: () => void }) {
  const { data: p, isLoading, isError, error } = useProductDetail(productId);
  const [tab, setTabState] = useState<TabId>('summary');
  // Cada pestaña se monta la primera vez que se abre (B-27: abrir el producto no pide movimientos ni historial) y después queda
  // montada, para no perder lo escrito en «Editar» al cambiar de pestaña.
  const [opened, setOpened] = useState<ReadonlySet<TabId>>(() => new Set<TabId>(['summary']));
  const setTab = useCallback((id: TabId) => {
    setTabState(id);
    setOpened((current) => (current.has(id) ? current : new Set([...current, id])));
  }, []);
  const [edit, setEdit] = useState<EditStatus>(IDLE);
  const [resets, setResets] = useState(0);
  const onStatus = useCallback((status: EditStatus) => setEdit(status), []);

  const footer = p && (
    <div className="flex w-full flex-wrap items-center justify-between gap-3">
      <ActiveToggle p={p} />
      {tab === 'edit' && (
        <div className="flex items-center gap-2">
          {edit.dirty && (
            <button type="button" className="btn btn-ghost" onClick={() => setResets((n) => n + 1)} disabled={edit.saving}>
              Descartar cambios
            </button>
          )}
          <button type="submit" form={FORM_ID} className="btn btn-primary" disabled={!edit.canSave || edit.saving}>
            {edit.saving ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </div>
      )}
    </div>
  );

  return (
    <Dialog
      title={p ? `${p.brand.name} · ${p.manufacturerRef}` : 'Detalle del producto'}
      size="xl"
      onClose={onClose}
      footer={footer}
      toolbar={
        p && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs tabs={TABS} active={tab} onChange={(id) => setTab(id as TabId)} label="Secciones del producto" idPrefix="product" />
            <div className="flex items-center gap-2 text-xs">
              <span className="rounded-md bg-surface-2 px-2 py-1 font-mono text-muted">{p.sku}</span>
              {!p.isActive && <span className="badge bg-danger-soft text-danger">Desactivado</span>}
            </div>
          </div>
        )
      }
    >
      {isLoading && <div className="skeleton h-72 w-full" />}
      {isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error.message}
        </p>
      )}
      {p && (
        <>
          <div id="product-panel-summary" role="tabpanel" aria-labelledby="product-tab-summary" hidden={tab !== 'summary'}>
            <ProductSummary p={p} />
          </div>
          {/* The form stays mounted while another tab is open, so unsaved edits are not lost. */}
          <div id="product-panel-edit" role="tabpanel" aria-labelledby="product-tab-edit" hidden={tab !== 'edit'}>
            {opened.has('edit') && (
              <ProductEditForm key={`${p.updatedAt}-${resets}`} p={p} formId={FORM_ID} onStatus={onStatus} onSaved={() => setTab('summary')} />
            )}
          </div>
          <div id="product-panel-movements" role="tabpanel" aria-labelledby="product-tab-movements" hidden={tab !== 'movements'}>
            {opened.has('movements') && <ProductMovements p={p} />}
          </div>
          <div id="product-panel-prices" role="tabpanel" aria-labelledby="product-tab-prices" hidden={tab !== 'prices'}>
            {opened.has('prices') && <ProductPriceHistory productId={p.id} />}
          </div>
        </>
      )}
    </Dialog>
  );
}
