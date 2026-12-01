import { useState } from 'react';
import { TabPanel, Tabs } from '../../components/Tabs';
import { OrdersTab } from './OrdersTab';
import { SuggestionsTab } from './SuggestionsTab';

type Tab = 'suggestions' | 'orders';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'suggestions', label: 'Por pedir' },
  { id: 'orders', label: 'Pedidos realizados' },
];

export function OrdersPage() {
  const [tab, setTab] = useState<Tab>('suggestions');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold">Pedidos a proveedores</h1>
        <p className="text-muted">Arma los pedidos de lo que se agotó y registra cuando llega la mercancía.</p>
      </div>

      {/* B-26: el componente común de pestañas (flechas ← →, Inicio y Fin) en lugar de una copia sin teclado. */}
      <div data-tour="orders-tabs">
        <Tabs tabs={TABS} active={tab} onChange={(id) => setTab(id as Tab)} label="Secciones de pedidos" idPrefix="orders" />
      </div>

      <TabPanel idPrefix="orders" active={tab}>
        {tab === 'suggestions' ? <SuggestionsTab /> : <OrdersTab />}
      </TabPanel>
    </div>
  );
}
