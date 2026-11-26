import { useCallback, useState } from 'react';

export interface PageState {
  key: string;
  page: number;
}

/** La página vigente: la guardada si los filtros (`key`) no cambiaron; si cambiaron, la 1. */
export const pageFor = (state: PageState, key: string): number => (state.key === key ? state.page : 1);

type PageUpdate = number | ((current: number) => number);

/**
 * Página de una lista que vuelve a 1 cuando cambian sus filtros (M-19 de AUDITORIA.md), EN EL MISMO render: antes se hacía con
 * un useEffect y la lista pedía primero «filtros nuevos + página vieja» y después la página 1 (dos peticiones, a veces inválidas).
 * `key` resume los filtros (p. ej. JSON.stringify de sus valores).
 */
export function usePageFor(key: string): [number, (next: PageUpdate) => void] {
  const [state, setState] = useState<PageState>({ key, page: 1 });
  const setPage = useCallback(
    (next: PageUpdate) =>
      setState((current) => {
        const page = pageFor(current, key);
        return { key, page: typeof next === 'function' ? next(page) : next };
      }),
    [key],
  );
  return [pageFor(state, key), setPage];
}
