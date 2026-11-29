import { useEffect, useState } from 'react';

export type Route = 'tablero' | 'inventario' | 'pedidos' | 'historial' | 'configuracion' | 'ventas' | 'caja' | 'pagos' | 'libro';

const ROUTES: readonly Route[] = ['tablero', 'inventario', 'pedidos', 'historial', 'configuracion', 'ventas', 'caja', 'pagos', 'libro'];

function currentRoute(): Route {
  const name = window.location.hash.replace(/^#\/?/, '');
  return (ROUTES as readonly string[]).includes(name) ? (name as Route) : 'inventario';
}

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
