import { Suspense, lazy, useEffect, useState } from 'react';
import { CloseIcon, HelpIcon, MenuIcon } from './components/Icons';
import { AccountActions, ApiStatus, Logo, NavLinks, Sidebar, type ApiState } from './components/Sidebar';
import { Tour } from './components/Tour';
import { PAYABLES_TOUR } from './features/payables/tourSteps';
import { CASH_TOUR } from './features/cash/tourSteps';
import { HISTORY_TOUR, INVENTORY_TOUR, ORDERS_TOUR, SETTINGS_TOUR } from './features/inventory/tourSteps';
import { usePayableAlerts } from './features/payables/payablesQueries';
import { SALES_TOUR } from './features/sales/tourSteps';
import { useUser } from './lib/auth';
import { useSuggestions } from './lib/queries';
import { routeHref, useRoute, type Route } from './lib/route';
import type { TourStep } from './components/Tour';

// Each screen is loaded when it is opened: the first load downloads far less (a salesperson never downloads the administrator's screens).
const CashPage = lazy(() => import('./features/cash/CashPage').then((m) => ({ default: m.CashPage })));
const PayablesPage = lazy(() => import('./features/payables/PayablesPage').then((m) => ({ default: m.PayablesPage })));
const InventoryPage = lazy(() => import('./features/inventory/InventoryPage').then((m) => ({ default: m.InventoryPage })));
const HistoryPage = lazy(() => import('./features/history/HistoryPage').then((m) => ({ default: m.HistoryPage })));
const OrdersPage = lazy(() => import('./features/orders/OrdersPage').then((m) => ({ default: m.OrdersPage })));
const SalesPage = lazy(() => import('./features/sales/SalesPage').then((m) => ({ default: m.SalesPage })));
const FiscalBookPage = lazy(() => import('./features/fiscal/FiscalBookPage').then((m) => ({ default: m.FiscalBookPage })));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));

/** Each screen has its own guide, offered automatically the first time it is opened . */
const SCREENS: Partial<Record<Route, { tourKey: string; steps: readonly TourStep[] }>> = {
  inventario: { tourKey: 'maxi.tour.done', steps: INVENTORY_TOUR },
  pedidos: { tourKey: 'maxi.tour.orders.done', steps: ORDERS_TOUR },
  historial: { tourKey: 'maxi.tour.history.done', steps: HISTORY_TOUR },
  configuracion: { tourKey: 'maxi.tour.settings.done', steps: SETTINGS_TOUR },
  ventas: { tourKey: 'maxi.tour.sales.done', steps: SALES_TOUR },
  caja: { tourKey: 'maxi.tour.cash.done', steps: CASH_TOUR },
  pagos: { tourKey: 'maxi.tour.payables.done', steps: PAYABLES_TOUR },
};

const HEALTH_POLL_MS = 10_000;

/** Checks the API now and then, so the badge recovers if the API starts late or restarts. */
function useApiStatus(): ApiState {
  const [state, setState] = useState<ApiState>('cargando');
  useEffect(() => {
    let cancelled = false;
    const check = () => {
      fetch('/api/health')
        .then((res) => !cancelled && setState(res.ok ? 'conectada' : 'error'))
        .catch(() => !cancelled && setState('error'));
    };
    check();
    const timer = setInterval(check, HEALTH_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);
  return state;
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function saveFlag(key: string): void {
  try {
    localStorage.setItem(key, '1');
  } catch {
    /* storage blocked: the guide will simply be offered again next time */
  }
}

export function App() {
  const api = useApiStatus();
  const { role } = useUser();
  const isAdmin = role === 'ADMIN';
  const requestedRoute = useRoute();
  // A salesperson can only be in Ventas, whatever the address says (the API refuses the rest anyway).
  const route: Route = isAdmin ? requestedRoute : 'ventas';
  const [menuOpen, setMenuOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  // Products that still need an order (not already covered by one): the menu badge draws attention to them.
  const suggestions = useSuggestions(false, isAdmin);
  const groups = suggestions.data?.groups ?? [];
  const uncovered = (withSupplier: boolean) =>
    groups.filter((g) => (g.supplier !== null) === withSupplier).flatMap((g) => g.items.filter((i) => !i.covered)).length;
  const pending = { urgent: uncovered(true), info: uncovered(false) };
  // Bills late or due within a few days: the menu warns before the deadline.
  const billAlerts = usePayableAlerts(isAdmin).data;
  const bills = { overdue: billAlerts?.overdue ?? 0, dueSoon: billAlerts?.dueSoon ?? 0 };

  const screen = SCREENS[route];
  const tourKey = screen?.tourKey ?? '';
  const tourSteps = screen?.steps ?? [];

  useEffect(() => {
    if (!isAdmin && requestedRoute !== 'ventas') window.location.hash = routeHref('ventas');
  }, [isAdmin, requestedRoute]);

  // First visit to each screen: offer its guide automatically (after the page has drawn).
  useEffect(() => {
    if (!tourKey || readFlag(tourKey)) return;
    const timer = window.setTimeout(() => setTourOpen(true), 700);
    return () => window.clearTimeout(timer);
  }, [tourKey]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const closeTour = () => {
    setTourOpen(false);
    saveFlag(tourKey);
  };

  return (
    <div className="min-h-screen md:flex">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[80] focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:shadow-pop"
      >
        Saltar al contenido
      </a>

      <Sidebar route={route} pending={pending} bills={bills} api={api} />

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-surface/90 px-4 py-3 backdrop-blur md:hidden">
        <Logo className="h-6 w-auto" />
        <button type="button" aria-label="Abrir menú" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)} className="btn btn-secondary !px-3">
          <MenuIcon />
        </button>
      </header>

      {/* Mobile drawer */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Menú">
          <button type="button" aria-label="Cerrar menú" className="absolute inset-0 bg-[var(--overlay)] backdrop-blur-sm" onClick={() => setMenuOpen(false)} />
          <div className="animate-slide-in absolute left-0 top-0 flex h-full w-72 max-w-[85%] flex-col justify-between border-r border-line bg-surface p-6 shadow-pop">
            <div className="flex flex-col gap-8">
              <div className="flex items-center justify-between">
                <Logo className="h-6 w-auto" />
                <button type="button" aria-label="Cerrar menú" onClick={() => setMenuOpen(false)} className="btn btn-ghost !px-2">
                  <CloseIcon />
                </button>
              </div>
              <NavLinks route={route} pending={pending} bills={bills} expanded onNavigate={() => setMenuOpen(false)} />
            </div>
            <div className="flex flex-col gap-4">
              <AccountActions expanded />
              <ApiStatus state={api} expanded />
            </div>
          </div>
        </div>
      )}

      {/* Bottom space: the floating guide button, plus a bottom bar when there is one (--bottom-bar), never cover the end of the page. */}
      <main id="contenido" className="min-w-0 flex-1 px-4 pb-[calc(6rem+var(--bottom-bar,0px))] pt-6 sm:px-8 md:pt-8">
        <div className="mx-auto max-w-6xl">
          <Suspense fallback={<div className="skeleton h-72 w-full" aria-label="Cargando la pantalla" />}>
            {route === 'ventas' ? (
              <SalesPage />
            ) : route === 'caja' ? (
              <CashPage />
            ) : route === 'pagos' ? (
              <PayablesPage />
            ) : route === 'libro' ? (
              <FiscalBookPage />
            ) : route === 'pedidos' ? (
              <OrdersPage />
            ) : route === 'historial' ? (
              <HistoryPage />
            ) : route === 'configuracion' ? (
              <SettingsPage />
            ) : (
              <InventoryPage />
            )}
          </Suspense>
        </div>
      </main>

      {/* The guide: a small floating button in the corner, so nothing pushes the page down. Above a bottom bar when there is one. */}
      {screen && !tourOpen && (
        <button
          type="button"
          onClick={() => setTourOpen(true)}
          data-tour="help"
          aria-label="Abrir la guía de esta pantalla"
          title="Guía de esta pantalla"
          className="group fixed bottom-[calc(var(--bottom-bar,0px)+1.25rem)] right-5 z-30 flex h-11 min-w-11 items-center justify-center rounded-full border border-accent/40 bg-surface px-3 text-accent shadow-pop transition-all hover:border-accent hover:bg-accent-soft focus-visible:bg-accent-soft"
        >
          <HelpIcon size={20} strokeWidth={2.5} />
          {/* Hidden until hover/focus; its left margin appears with it, so the "?" stays centered in the circle. */}
          <span className="max-w-0 overflow-hidden whitespace-nowrap text-sm font-semibold transition-all duration-200 group-hover:ml-1.5 group-hover:max-w-24 group-focus-visible:ml-1.5 group-focus-visible:max-w-24">
            Guía
          </span>
        </button>
      )}

      {tourOpen && screen && <Tour key={route} steps={tourSteps} onClose={closeTour} />}
    </div>
  );
}
