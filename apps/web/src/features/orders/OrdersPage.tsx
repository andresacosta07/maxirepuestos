import { useState } from 'react';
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

      <div role="tablist" aria-label="Secciones de pedidos" className="inline-flex gap-1 rounded-xl bg-surface-2 p-1" data-tour="orders-tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${tab === t.id ? 'bg-surface text-text shadow-card' : 'text-muted hover:text-text'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'suggestions' ? <SuggestionsTab /> : <OrdersTab />}
      </div>
    </div>
  );
}
