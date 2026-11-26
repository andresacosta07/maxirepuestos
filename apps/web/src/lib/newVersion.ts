import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/**
 * Cuando la app se actualiza (se vuelve a compilar) mientras alguien la tiene abierta, su navegador sigue con la versión vieja: al
 * abrir una pantalla que aún no había cargado pide un archivo que ya no existe y la pantalla no carga («Failed to fetch dynamically
 * imported module»). La solución es recargar la página para tomar la versión nueva, pero como máximo una vez cada
 * RELOAD_COOLDOWN_MS: si el servidor está caído, recargar en bucle no ayuda.
 */
export const RELOAD_COOLDOWN_MS = 30_000;
const STORAGE_KEY = 'maxi.lastVersionReload';

/** Si toca recargar: nunca se recargó, o la última vez fue hace más de RELOAD_COOLDOWN_MS. */
export function shouldReload(lastReloadAt: number | null, now: number): boolean {
  return lastReloadAt === null || !Number.isFinite(lastReloadAt) || now - lastReloadAt > RELOAD_COOLDOWN_MS;
}

function readLastReload(): number | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw === null ? null : Number(raw);
  } catch {
    return null;
  }
}

/** Recarga la página para tomar la versión nueva (respetando la espera mínima). Devuelve true si recargó. */
export function reloadForNewVersion(): boolean {
  const now = Date.now();
  if (!shouldReload(readLastReload(), now)) return false;
  try {
    sessionStorage.setItem(STORAGE_KEY, String(now));
  } catch {
    // sin almacenamiento: igual se recarga (el navegador conserva poco riesgo de bucle: el error vuelve a esperar al usuario)
  }
  window.location.reload();
  return true;
}

/** Escucha el aviso de Vite cuando falla la carga de un archivo de la app. Se llama una vez al arrancar. */
export function listenForNewVersion(): void {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadForNewVersion()) event.preventDefault();
  });
}

/** Como React.lazy, pero si el archivo de la pantalla ya no existe (versión nueva), recarga la página para tomarla. */
export function lazyPage<T extends ComponentType<object>>(load: () => Promise<{ default: T }>): LazyExoticComponent<T> {
  return lazy(() =>
    load().catch((error: unknown) => {
      reloadForNewVersion();
      throw error;
    }),
  );
}
