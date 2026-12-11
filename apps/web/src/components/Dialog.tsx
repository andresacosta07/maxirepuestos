import { useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from './Icons';
import { useModalFocus } from './useModalFocus';

interface DialogProps {
  title: string;
  onClose: () => void;
  /** "drawer" entra desde la derecha; "modal" queda centrada. */
  variant?: 'drawer' | 'modal';
  /** "xl" es una ventana ancha y alta para pantallas densas (detalle de producto); deja todo a la vista. */
  size?: 'md' | 'xl' | 'full' | 'screen';
  /** Se muestra bajo el título y encima del contenido con desplazamiento (pestañas, etiquetas…). */
  toolbar?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/** Ventana accesible: el foco entra y no se escapa, Esc la cierra y la página de atrás no se desplaza (useModalFocus). */
export function Dialog({ title, onClose, variant = 'modal', size = 'md', toolbar, children, footer }: DialogProps) {
  const panel = useRef<HTMLDivElement>(null);
  useModalFocus(panel, onClose);
  const titleId = `dialog-title-${title.replace(/\W+/g, '-').toLowerCase()}`;

  const isDrawer = variant === 'drawer';
  return createPortal(
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Cerrar"
        className="absolute inset-0 cursor-default bg-[var(--overlay)] backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={
          isDrawer
            ? 'animate-slide-in absolute right-0 top-0 flex h-full w-full max-w-xl flex-col border-l border-line bg-surface shadow-pop outline-none'
            : size === 'screen'
              ? // Toda la pantalla, sin márgenes (2026-12-11, pedido del usuario): recibir mercancía con todas sus columnas a la vista.
                'animate-pop-in absolute inset-0 flex flex-col bg-surface outline-none'
              : size === 'full'
                ? // Casi toda la pantalla (2026-12-09, pedido del usuario): para armar un pedido con su catálogo a la vista.
                  'animate-pop-in absolute inset-2 flex flex-col rounded-2xl border border-line bg-surface shadow-pop outline-none sm:inset-4'
                : size === 'xl'
                  ? 'animate-pop-in absolute left-1/2 top-1/2 flex h-[min(94vh,52rem)] supports-[height:1dvh]:h-[min(94dvh,52rem)] w-[min(96vw,68rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-line bg-surface shadow-pop outline-none'
                  : 'animate-pop-in absolute left-1/2 top-1/2 flex max-h-[90vh] supports-[height:1dvh]:max-h-[90dvh] w-[min(92vw,44rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-line bg-surface shadow-pop outline-none'
        }
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
          <h2 id={titleId} className="text-xl font-semibold">
            {title}
          </h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="btn btn-ghost !min-h-9 !px-2">
            <CloseIcon />
          </button>
        </header>
        {toolbar && <div className="border-b border-line px-5 py-3 sm:px-6">{toolbar}</div>}
        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-line px-5 py-4 sm:px-6">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
