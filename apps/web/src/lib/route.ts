import { useEffect, useState } from 'react';

export type Route = 'tablero' | 'inventario' | 'pedidos' | 'historial' | 'configuracion' | 'ventas' | 'caja' | 'pagos' | 'libro';

const ROUTES: readonly Route[] = ['tablero', 'inventario', 'pedidos', 'historial', 'configuracion', 'ventas', 'caja', 'pagos', 'libro'];

/** La pantalla con que abre la app si la dirección no nombra otra (2026-12-02, decisión del usuario: Ventas, antes Inventario). */
export const HOME_ROUTE: Route = 'ventas';

/** La pantalla de una dirección («#/pedidos» → pedidos); vacía o desconocida → HOME_ROUTE. */
export function routeFromHash(hash: string): Route {
  const name = hash.replace(/^#\/?/, '');
  return (ROUTES as readonly string[]).includes(name) ? (name as Route) : HOME_ROUTE;
}

const currentRoute = (): Route => routeFromHash(window.location.hash);

/** Minimal hash router (#/inventario, #/pedidos): no extra dependency, works when the API serves the build. */
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(currentRoute);
  useEffect(() => {
    const onChange = () => setRoute(currentRoute());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

export const routeHref = (route: Route): string => `#/${route}`;

/** El nombre de cada pantalla en la pestaña del navegador (B-26: antes todas decían «Inventario»). */
export const ROUTE_TITLES: Record<Route, string> = {
  tablero: 'Tablero',
  inventario: 'Inventario',
  pedidos: 'Pedidos',
  historial: 'Historial',
  configuracion: 'Configuración',
  ventas: 'Ventas',
  caja: 'Cierre de caja',
  pagos: 'Cuentas por pagar',
  libro: 'Libro fiscal',
};
