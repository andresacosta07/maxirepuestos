import { useState } from 'react';
import { formatCop } from '@maxi/shared';
import { BottomBar } from '../../components/BottomBar';
import { TagIcon } from '../../components/Icons';
import { TabPanel, Tabs } from '../../components/Tabs';
import { useToast } from '../../components/Toast';
import { productNames } from '../../lib/productNames';
import { ProductLookup } from '../catalog/ProductLookup';
import type { SellerProduct } from '../catalog/sellerQueries';
import { SaleDialog } from './SaleDialog';
import { SaleDone } from './SaleDone';
import { SalesHistory } from './SalesHistory';
import { EMPTY_DRAFT, addProduct, draftTotals, type Draft } from './saleDraft';
import { RegisterClosedNotice } from './RegisterClosedNotice';
import { useSalesRegister, type SaleResult } from './salesQueries';

/**
 * Ventas: the product lookup (price, stock, status, position and side; no costs and no supplier column) with an «Agregar» button
 * per part, and the «Venta actual» that collects parts, used parts and labor, the customer and the payments.
 */
const TABS = [
  { id: 'sell', label: 'Vender' },
  { id: 'history', label: 'Ventas realizadas' },
] as const;

export function SalesPage() {
  const [tab, setTab] = useState<'sell' | 'history'>('sell');
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<SaleResult | null>(null);
  const toast = useToast();
  const count = draft.lines.length;
  const total = draftTotals(draft).total;
  const registerClosed = useSalesRegister().data?.closed ?? false;

  function add(product: SellerProduct) {
    const { name, detail } = productNames(product);
    setDraft((d) => ({
      ...d,
      lines: addProduct(d.lines, {
        id: product.id,
        label: name,
        detail,
        salePrice: product.salePrice,
        stockOnHand: product.stockOnHand,
      }),
    }));
    toast('success', `${name} agregado a la venta`);
  }

  function saved(sale: SaleResult) {
    setOpen(false);
    setDraft(EMPTY_DRAFT);
    setDone(sale);
  }

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Ventas</h1>
          <p className="text-muted">Busca los repuestos y agrégalos a la venta. Si ves uno agotado o con stock bajo, avisa al administrador.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setOpen(true)} data-tour="sales-cart">
          <TagIcon size={18} /> Venta actual{count > 0 ? ` (${count})` : ''}
        </button>
      </div>

      {registerClosed && <RegisterClosedNotice />}

      <div data-tour="sales-tabs">
        <Tabs tabs={TABS} active={tab} onChange={(id) => setTab(id as 'sell' | 'history')} label="Secciones de ventas" idPrefix="sales" />
      </div>

      <TabPanel idPrefix="sales" active={tab}>
        {tab === 'sell' ? <ProductLookup onAdd={add} /> : <SalesHistory />}
      </TabPanel>

      {tab === 'sell' && count > 0 && !open && (
        <BottomBar label="Venta actual">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <p className="text-sm">
              <strong>
                {count} {count === 1 ? 'línea' : 'líneas'}
              </strong>{' '}
              en la venta · Total <strong className="tabular">{formatCop(total)}</strong>
            </p>
            <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
              Ver venta y cobrar
            </button>
          </div>
        </BottomBar>
      )}

      {open && <SaleDialog draft={draft} setDraft={setDraft} onAddProduct={add} onClose={() => setOpen(false)} onSaved={saved} />}
      {done && <SaleDone sale={done} onClose={() => setDone(null)} />}
    </div>
  );
}
