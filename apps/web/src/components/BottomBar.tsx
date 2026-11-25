import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** CSS variable with the height of the bar on screen (0 when there is none). */
export const BOTTOM_BAR_VAR = '--bottom-bar';

/**
 * A bar fixed at the bottom of the screen (e.g. «Ver venta y cobrar»). While it is visible it publishes its height in
 * --bottom-bar, so the floating guide button, the notices and the end of the page move up instead of covering it.
 * It starts where the side menu ends (--nav-width), so it never covers the menu either.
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
      // z-20: under the side menu (z-30) when it opens over the page, and under the floating guide button.
      className="fixed bottom-0 left-0 right-0 z-20 border-t border-line bg-surface/95 px-4 py-3 shadow-pop backdrop-blur transition-[left] duration-300 ease-out md:left-[var(--nav-width,4.5rem)]"
    >
      {children}
    </div>
  );
}
