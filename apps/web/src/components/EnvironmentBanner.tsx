import { useEffect, useState } from 'react';

/**
 * Aviso del AMBIENTE DE PRUEBAS (APP_ENV=qa en el .env de esa copia): fijo arriba en TODAS las pantallas, también en la de
 * acceso, para que nadie cargue datos reales ahí. No empuja el contenido (va encima, sin recibir clics). En producción no se ve.
 */
export function EnvironmentBanner() {
  const [qa, setQa] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((res) => (res.ok ? (res.json() as Promise<{ environment?: string }>) : null))
      .then((body) => !cancelled && setQa(body?.environment === 'qa'))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  if (!qa) return null;
  return (
    <p
      role="note"
      className="pointer-events-none fixed left-1/2 top-2 z-[90] -translate-x-1/2 whitespace-nowrap rounded-full border border-warn/40 bg-warn-soft px-4 py-1 text-xs font-bold uppercase tracking-wide text-warn shadow-pop backdrop-blur"
    >
      Ambiente de pruebas · los datos no son reales
    </p>
  );
}
