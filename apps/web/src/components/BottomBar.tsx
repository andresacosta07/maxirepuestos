import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** Variable CSS con la altura de la barra en pantalla (0 cuando no hay). */
export const BOTTOM_BAR_VAR = '--bottom-bar';

/**
 * Una barra fija abajo en la pantalla (p. ej. «Ver venta y cobrar»). Mientras se ve publica su altura en --bottom-bar, así
 * el botón flotante de la guía, los avisos y el final de la página suben en vez de taparla.
 * Empieza donde termina el menú lateral (--nav-width), así tampoco tapa el menú.
 */
export function BottomBar({ children, label }: { children: ReactNode; label: string }) {
  const bar = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = bar.current;
    if (!element) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty(BOTTOM_BAR_VAR, `${element.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty(BOTTOM_BAR_VAR);
    };
  }, []);

  return (
    <div
      ref={bar}
      role="region"
      aria-label={label}
      // z-20: debajo del menú lateral (z-30) cuando se abre sobre la página, y debajo del botón flotante de la guía.
      className="fixed bottom-0 left-0 right-0 z-20 border-t border-line bg-surface/95 px-4 py-3 shadow-pop backdrop-blur transition-[left] duration-300 ease-out md:left-[var(--nav-width,4.5rem)]"
    >
      {children}
    </div>
  );
}
