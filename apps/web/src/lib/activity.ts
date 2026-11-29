import { isRecentActivity, USER_ACTIVE_HEADER } from '@maxi/shared';

/**
 * La última vez que la PERSONA usó la app (clic, teclado, rueda del mouse o toque). Las peticiones que la web hace sola
 * (actualizaciones automáticas) no cuentan: así la sesión se cierra tras 12 h sin usar la app, aunque la pestaña siga abierta.
 */
let lastActivity = Date.now();

if (typeof window !== 'undefined') {
  const mark = () => {
    lastActivity = Date.now();
  };
  for (const event of ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const) window.addEventListener(event, mark, { passive: true, capture: true });
}

/** El encabezado que avisa al servidor que la persona está usando la app (vacío si no la ha usado en los últimos minutos). */
export function activityHeaders(now = Date.now()): Record<string, string> {
  return isRecentActivity(lastActivity, now) ? { [USER_ACTIVE_HEADER]: '1' } : {};
}
