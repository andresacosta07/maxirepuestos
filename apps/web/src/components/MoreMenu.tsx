import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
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
 */
export function MoreMenu({ items, label = 'Más opciones', tour }: { items: MoreMenuItem[]; label?: string; tour?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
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
          id={menuId}
          role="menu"
          className="animate-pop-in absolute right-0 origin-top-right z-30 mt-2 w-72 rounded-2xl border border-line bg-surface p-1.5 shadow-pop"
        >
          {items.map((item) =>
            item.href ? (
              <a key={item.label} role="menuitem" href={item.href} download={item.download} className={itemClass} onClick={() => setOpen(false)}>
                {content(item)}
              </a>
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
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
