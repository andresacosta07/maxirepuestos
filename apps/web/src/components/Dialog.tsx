import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from './Icons';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The dialogs that are open now, the last one being on top. */
const openDialogs: symbol[] = [];

interface DialogProps {
  title: string;
  onClose: () => void;
  /** "drawer" slides in from the right; "modal" is centered. */
  variant?: 'drawer' | 'modal';
  /** "xl" is a wide, tall modal for dense screens (product detail); it keeps everything in view. */
  size?: 'md' | 'xl';
  /** Shown under the title and above the scrolling body (tabs, badges…). */
  toolbar?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/** Accessible dialog: focus moves in and is trapped, Esc closes, the page behind does not scroll. */
export function Dialog({ title, onClose, variant = 'modal', size = 'md', toolbar, children, footer }: DialogProps) {
  const panel = useRef<HTMLDivElement>(null);
  // Always the latest onClose, without re-running the effect (which would re-order stacked dialogs and steal focus).
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const titleId = `dialog-title-${title.replace(/\W+/g, '-').toLowerCase()}`;

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const node = panel.current;
    const firstField = node?.querySelector<HTMLElement>('[data-autofocus]');
    (firstField ?? node)?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const me = Symbol('dialog');
    openDialogs.push(me);

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // With dialogs stacked (a confirmation over an order), only the top one closes.
        if (openDialogs[openDialogs.length - 1] !== me) return;
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab' || !node) return;
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      openDialogs.splice(openDialogs.indexOf(me), 1);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, []);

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
            : size === 'xl'
              ? 'animate-pop-in absolute left-1/2 top-1/2 flex h-[min(94vh,52rem)] w-[min(96vw,68rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-line bg-surface shadow-pop outline-none'
              : 'animate-pop-in absolute left-1/2 top-1/2 flex max-h-[90vh] w-[min(92vw,44rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-line bg-surface shadow-pop outline-none'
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
