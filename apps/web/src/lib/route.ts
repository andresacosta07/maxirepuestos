import { useEffect, useState } from 'react';

export type Route = 'inventario' | 'pedidos' | 'historial' | 'configuracion' | 'ventas' | 'caja' | 'pagos' | 'libro';

const ROUTES: readonly Route[] = ['inventario', 'pedidos', 'historial', 'configuracion', 'ventas', 'caja', 'pagos', 'libro'];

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
