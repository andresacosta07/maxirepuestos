import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { menuKeyTarget } from '../lib/menuKeys';
import { MoreIcon } from './Icons';

export interface MoreMenuItem {
  icon: ReactNode;
  label: string;
  description: string;
  /** A link (e.g. a download) or an action. */
  href?: string;
  download?: boolean;
  onSelect?: () => void;
}

/**
 * A discreet "⋯" button for actions used only now and then (import, export…): they stay one click away without crowding the screen.
 * Closes with Escape, with a click outside or after choosing an option.
 * Teclado (B-26 de AUDITORIA.md): al abrir, el foco va a la primera opción; ↓ ↑ Inicio Fin se mueven entre opciones; Esc cierra y
 * devuelve el foco al botón; Tab cierra el menú.
 */
export function MoreMenu({ items, label = 'Más opciones', tour }: { items: MoreMenuItem[]; label?: string; tour?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const options = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  useEffect(() => {
    if (open) options()[0]?.focus();
  }, [open]);

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Tab') {
      setOpen(false);
      return;
    }
    const items = options();
    const target = menuKeyTarget(event.key, items.indexOf(document.activeElement as HTMLElement), items.length);
    if (target === null) return;
    event.preventDefault();
    items[target]?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const itemClass = 'flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-accent-soft focus-visible:bg-accent-soft';
  const content = (item: MoreMenuItem) => (
    <>
      <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">{item.icon}</span>
      <span>
        <span className="block text-sm font-semibold">{item.label}</span>
        <span className="block text-xs text-muted">{item.description}</span>
      </span>
    </>
  );

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        className="btn btn-secondary !px-3"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        data-tour={tour}
      >
        <MoreIcon size={20} />
      </button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          className="animate-pop-in absolute right-0 origin-top-right z-30 mt-2 w-72 rounded-2xl border border-line bg-surface p-1.5 shadow-pop"
        >
          {items.map((item) =>
            item.href ? (
              <a key={item.label} role="menuitem" tabIndex={-1} href={item.href} download={item.download} className={itemClass} onClick={() => setOpen(false)}>
                {content(item)}
              </a>
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={itemClass}
                onClick={() => {
                  setOpen(false);
                  item.onSelect?.();
                }}
              >
                {content(item)}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
