import { Suspense, useEffect, useState } from 'react';
import { HelpIcon, MenuIcon } from './components/Icons';
import { MobileMenu } from './components/MobileMenu';
import { ScreenErrorBoundary } from './components/ScreenErrorBoundary';
import { AccountActions, ApiStatus, Logo, NavLinks, Sidebar, type ApiState } from './components/Sidebar';
import { Tour } from './components/Tour';
import { PAYABLES_TOUR } from './features/payables/tourSteps';
import { CASH_TOUR } from './features/cash/tourSteps';
import { DASHBOARD_TOUR } from './features/dashboard/tourSteps';
import { HISTORY_TOUR, INVENTORY_TOUR, ORDERS_TOUR, SETTINGS_TOUR } from './features/inventory/tourSteps';
import { usePayableAlerts } from './features/payables/payablesQueries';
import { SALES_TOUR } from './features/sales/tourSteps';
import { useUser } from './lib/auth';
import { lazyPage } from './lib/newVersion';
import { useSuggestions } from './lib/queries';
import { ROUTE_TITLES, routeHref, useRoute, type Route } from './lib/route';
import type { TourStep } from './components/Tour';

// Each screen is loaded when it is opened: the first load downloads far less (a salesperson never downloads the administrator's screens).
const CashPage = lazyPage(() => import('./features/cash/CashPage').then((m) => ({ default: m.CashPage })));
const PayablesPage = lazyPage(() => import('./features/payables/PayablesPage').then((m) => ({ default: m.PayablesPage })));
const InventoryPage = lazyPage(() => import('./features/inventory/InventoryPage').then((m) => ({ default: m.InventoryPage })));
const HistoryPage = lazyPage(() => import('./features/history/HistoryPage').then((m) => ({ default: m.HistoryPage })));
const OrdersPage = lazyPage(() => import('./features/orders/OrdersPage').then((m) => ({ default: m.OrdersPage })));
const SalesPage = lazyPage(() => import('./features/sales/SalesPage').then((m) => ({ default: m.SalesPage })));
const DashboardPage = lazyPage(() => import('./features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const FiscalBookPage = lazyPage(() => import('./features/fiscal/FiscalBookPage').then((m) => ({ default: m.FiscalBookPage })));
const SettingsPage = lazyPage(() => import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));

/** Each screen has its own guide, offered automatically the first time it is opened . */
const SCREENS: Partial<Record<Route, { tourKey: string; steps: readonly TourStep[] }>> = {
  tablero: { tourKey: 'maxi.tour.dashboard.done', steps: DASHBOARD_TOUR },
  inventario: { tourKey: 'maxi.tour.done', steps: INVENTORY_TOUR },
  pedidos: { tourKey: 'maxi.tour.orders.done', steps: ORDERS_TOUR },
  historial: { tourKey: 'maxi.tour.history.done', steps: HISTORY_TOUR },
  configuracion: { tourKey: 'maxi.tour.settings.done', steps: SETTINGS_TOUR },
  ventas: { tourKey: 'maxi.tour.sales.done', steps: SALES_TOUR },
  caja: { tourKey: 'maxi.tour.cash.done', steps: CASH_TOUR },
  pagos: { tourKey: 'maxi.tour.payables.done', steps: PAYABLES_TOUR },
};

const HEALTH_POLL_MS = 10_000;

/**
 * Revisa la API cada tanto (el indicador se recupera si la API arranca tarde o se reinicia). También dice si es el ambiente de
 * PRUEBAS (APP_ENV=qa en el .env de esa copia), para avisarlo en todas las pantallas.
 */
function useApiStatus(): { state: ApiState; qa: boolean } {
  const [state, setState] = useState<ApiState>('cargando');
  const [qa, setQa] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const check = () => {
      fetch('/api/health')
        .then(async (res) => {
          if (cancelled) return;
          setState(res.ok ? 'conectada' : 'error');
          const body = (await res.json().catch(() => null)) as { environment?: string } | null;
          if (!cancelled) setQa(body?.environment === 'qa');
        })
        .catch(() => !cancelled && setState('error'));
    };
    check();
    const timer = setInterval(check, HEALTH_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);
  return { state, qa };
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
  const { state: api, qa } = useApiStatus();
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
    document.title = `${qa ? '[PRUEBAS] ' : ''}Maxi Repuestos · ${ROUTE_TITLES[route]}`;
  }, [route, qa]);

  useEffect(() => {
    if (!isAdmin && requestedRoute !== 'ventas') window.location.hash = routeHref('ventas');
  }, [isAdmin, requestedRoute]);

  // First visit to each screen: offer its guide automatically (after the page has drawn).
  useEffect(() => {
    if (!tourKey || readFlag(tourKey)) return;
    const timer = window.setTimeout(() => setTourOpen(true), 700);
    return () => window.clearTimeout(timer);
  }, [tourKey]);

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

      {/* Ambiente de PRUEBAS: aviso fijo en todas las pantallas (no empuja el contenido), para no cargar datos reales aquí. */}
      {qa && (
        <p
          role="note"
          className="pointer-events-none fixed left-1/2 top-2 z-[70] -translate-x-1/2 rounded-full border border-warn/40 bg-warn-soft px-4 py-1 text-xs font-bold uppercase tracking-wide text-warn shadow-pop backdrop-blur"
        >
          Ambiente de pruebas · los datos no son reales
        </p>
      )}

      <Sidebar route={route} pending={pending} bills={bills} api={api} />

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-surface/90 px-4 py-3 backdrop-blur md:hidden">
        <Logo className="h-6 w-auto" />
        <button type="button" aria-label="Abrir menú" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)} className="btn btn-secondary !px-3">
          <MenuIcon />
        </button>
      </header>

      {/* Menú del celular */}
      {menuOpen && (
        <MobileMenu
          onClose={() => setMenuOpen(false)}
          top={<NavLinks route={route} pending={pending} bills={bills} expanded onNavigate={() => setMenuOpen(false)} />}
          bottom={
            <>
              <AccountActions expanded />
              <ApiStatus state={api} expanded />
            </>
          }
        />
      )}

      {/* Bottom space: the floating guide button, plus a bottom bar when there is one (--bottom-bar), never cover the end of the page. */}
      <main id="contenido" className="min-w-0 flex-1 px-4 pb-[calc(6rem+var(--bottom-bar,0px))] pt-6 sm:px-8 md:pt-8">
        <div className="mx-auto max-w-6xl">
          <ScreenErrorBoundary key={route}>
            <Suspense fallback={<div className="skeleton h-72 w-full" aria-label="Cargando la pantalla" />}>
              {route === 'tablero' ? (
                <DashboardPage />
              ) : route === 'ventas' ? (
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
          </ScreenErrorBoundary>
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
