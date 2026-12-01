import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface TourStep {
  /** Value of the data-tour attribute of the element to highlight. Omit for a centered welcome/goodbye card. */
  target?: string;
  title: string;
  body: string;
}

interface TourProps {
  steps: readonly TourStep[];
  onClose: () => void;
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PADDING = 8;
const GAP = 14;
const MARGIN = 12;

function findTarget(name: string | undefined): HTMLElement | null {
  if (!name) return null;
  const candidates = [...document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)];
  // The same step can exist twice (desktop and mobile layouts): take the one that is actually visible.
  return candidates.find((el) => el.getClientRects().length > 0) ?? null;
}

/** Step-by-step spotlight tour. Keyboard: ← → to move, Esc to leave. */
export function Tour({ steps, onClose }: TourProps) {
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [cardHeight, setCardHeight] = useState(220);
  const card = useRef<HTMLDivElement>(null);

  const step = steps[index] as TourStep;
  const isFirst = index === 0;
  const isLast = index === steps.length - 1;

  const next = useCallback(() => (isLast ? onClose() : setIndex((i) => i + 1)), [isLast, onClose]);
  const previous = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  const measure = useCallback(() => {
    const el = findTarget(step.target);
    if (!el) return setBox(null);
    const r = el.getBoundingClientRect();
    setBox({ top: r.top - PADDING, left: r.left - PADDING, width: r.width + PADDING * 2, height: r.height + PADDING * 2 });
  }, [step.target]);

  // Bring the target into view, then measure it (and keep measuring while the page moves or resizes).
  useLayoutEffect(() => {
    findTarget(step.target)?.scrollIntoView({ block: 'center', behavior: 'auto' });
    measure();
    setCardHeight(card.current?.offsetHeight ?? 220);
    card.current?.focus();
  }, [index, step.target, measure]);

  useEffect(() => {
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [measure]);

  /** B-26 de AUDITORIA.md: Tab da la vuelta dentro de la tarjeta de la guía y nunca se va a la página de atrás. */
  const keepFocusInside = useCallback((event: KeyboardEvent) => {
    const node = card.current;
    if (!node) return;
    const items = [...node.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    const active = document.activeElement;
    const outside = !(active instanceof Node) || !node.contains(active) || active === node;
    if (outside || (event.shiftKey ? active === first : active === last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }, []);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      else if (event.key === 'ArrowRight') next();
      else if (event.key === 'ArrowLeft') previous();
      else if (event.key === 'Tab') keepFocusInside(event);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previouslyFocused?.focus();
    };
  }, [next, previous, onClose, keepFocusInside]);

  const width = Math.min(window.innerWidth - MARGIN * 2, 380);
  const placement = (() => {
    if (!box) return { top: Math.max(MARGIN, (window.innerHeight - cardHeight) / 2), left: (window.innerWidth - width) / 2 };
    const below = box.top + box.height + GAP;
    const fitsBelow = below + cardHeight + MARGIN <= window.innerHeight;
    const above = box.top - GAP - cardHeight;
    const top = fitsBelow ? below : above >= MARGIN ? above : Math.max(MARGIN, window.innerHeight - cardHeight - MARGIN);
    const left = Math.min(Math.max(MARGIN, box.left), window.innerWidth - width - MARGIN);
    return { top, left };
  })();

  return createPortal(
    <div className="fixed inset-0 z-[70]">
      {/* Click shield: the page behind is not usable during the tour. */}
      <div className="absolute inset-0" aria-hidden="true" />
      {box ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-xl ring-2 ring-accent transition-all duration-300"
          style={{ top: box.top, left: box.left, width: box.width, height: box.height, boxShadow: '0 0 0 9999px var(--overlay)' }}
        />
      ) : (
        <div className="absolute inset-0 bg-[var(--overlay)]" aria-hidden="true" />
      )}

      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        tabIndex={-1}
        className="animate-pop-in fixed rounded-2xl border border-line bg-surface p-5 shadow-pop outline-none"
        style={{ width, top: placement.top, left: placement.left }}
      >
        <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-accent">
          Paso {index + 1} de {steps.length}
        </p>
        <h2 id="tour-title" className="text-lg font-semibold">
          {step.title}
        </h2>
        <p id="tour-body" className="mt-2 text-sm leading-relaxed text-muted">
          {step.body}
        </p>

        <div className="mt-4 flex items-center gap-1.5" aria-hidden="true">
          {steps.map((_, i) => (
            <span key={i} className={`h-1.5 rounded-full transition-all ${i === index ? 'w-5 bg-primary' : 'w-1.5 bg-line'}`} />
          ))}
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          <button type="button" onClick={onClose} className="btn btn-ghost !min-h-9 !px-3 text-sm">
            {isLast ? 'Cerrar' : 'Saltar guía'}
          </button>
          <div className="flex gap-2">
            {!isFirst && (
              <button type="button" onClick={previous} className="btn btn-secondary !min-h-9 text-sm">
                Anterior
              </button>
            )}
            <button type="button" onClick={next} className="btn btn-primary !min-h-9 text-sm">
              {isLast ? '¡Entendido!' : isFirst ? 'Empezar' : 'Siguiente'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
