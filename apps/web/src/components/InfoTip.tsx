import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GLOSSARY, type GlossaryKey } from '../lib/glossary';

const WIDTH = 288;
const MARGIN = 12;

/** A small ⓘ button that explains a term. Opens on hover, focus or click; Esc closes it. */
export function InfoTip({ term, label }: { term: GlossaryKey; label: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  function show() {
    const rect = button.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.min(Math.max(MARGIN, rect.left + rect.width / 2 - WIDTH / 2), window.innerWidth - WIDTH - MARGIN);
    setPos({ top: rect.bottom + 8, left });
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation(); // do not close the dialog behind
        close();
      }
    };
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={`¿Qué es ${label}?`}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onMouseEnter={show}
        onMouseLeave={() => setOpen(false)}
        onFocus={show}
        onBlur={() => setOpen(false)}
        onClick={() => (open ? setOpen(false) : show())}
        className="ml-1 inline-grid h-5 w-5 place-items-center rounded-full border border-line text-[11px] font-bold leading-none text-muted transition-colors hover:border-accent hover:text-accent"
      >
        i
      </button>
      {open &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            style={{ top: pos.top, left: pos.left, width: WIDTH }}
            className="animate-pop-in pointer-events-none fixed z-[90] rounded-xl border border-line bg-surface p-3 text-sm font-normal normal-case leading-relaxed tracking-normal text-text shadow-pop"
          >
            {GLOSSARY[term]}
          </div>,
          document.body,
        )}
    </>
  );
}
