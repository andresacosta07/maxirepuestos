import { useRef, type ReactNode } from 'react';
import { CloseIcon } from './Icons';
import { Logo } from './Sidebar';
import { useModalFocus } from './useModalFocus';

/**
 * El menú del celular: se comporta como una ventana (M-17 de AUDITORIA.md). El foco entra al botón «Cerrar menú», Tab no se
 * escapa a la página de atrás, Esc lo cierra y la página no se desplaza por detrás.
 */
export function MobileMenu({ onClose, top, bottom }: { onClose: () => void; top: ReactNode; bottom: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  useModalFocus(panel, onClose);

  return (
    <div className="fixed inset-0 z-40 md:hidden">
      <button type="button" tabIndex={-1} aria-label="Cerrar menú" className="absolute inset-0 bg-[var(--overlay)] backdrop-blur-sm" onClick={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Menú"
        tabIndex={-1}
        className="animate-slide-in absolute left-0 top-0 flex h-full w-72 max-w-[85%] flex-col justify-between gap-6 overflow-y-auto overscroll-contain border-r border-line bg-surface p-6 shadow-pop outline-none"
      >
        <div className="flex flex-col gap-8">
          <div className="flex items-center justify-between">
            <Logo className="h-6 w-auto" />
            <button type="button" aria-label="Cerrar menú" onClick={onClose} className="btn btn-ghost !px-2" data-autofocus>
              <CloseIcon />
            </button>
          </div>
          {top}
        </div>
        <div className="flex flex-col gap-4">{bottom}</div>
      </div>
    </div>
  );
}
