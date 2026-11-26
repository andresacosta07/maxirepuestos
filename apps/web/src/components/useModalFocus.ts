import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Paneles flotantes que se dibujan fuera de la ventana (p. ej. la lista de un selector con buscador, components/Select): el
 * foco dentro de ellos cuenta como «dentro» de la ventana.
 */
export const FLOATING_PANEL_ATTR = 'data-floating-panel';

/** Las ventanas abiertas ahora; la última es la de arriba. */
const openModals: symbol[] = [];

/**
 * Comportamiento de una ventana modal accesible (M-17 de AUDITORIA.md), común a Dialog y al menú del celular:
 * - al abrir, el foco entra (al campo con data-autofocus o al panel) y al cerrar vuelve a donde estaba;
 * - Esc cierra solo la ventana de arriba;
 * - Tab no se escapa a la página de atrás, ni siquiera cuando el foco quedó fuera (p. ej. el botón presionado desapareció
 *   y apareció un formulario): se devuelve adentro. Solo la ventana de arriba maneja Tab, para no robarle el foco;
 * - la página de atrás no se desplaza.
 */
export function useModalFocus(panel: RefObject<HTMLElement | null>, onClose: () => void): void {
  // Siempre el onClose más reciente, sin volver a correr el efecto (eso reordenaría las ventanas apiladas y robaría el foco).
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const node = panel.current;
    const firstField = node?.querySelector<HTMLElement>('[data-autofocus]');
    (firstField ?? node)?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const me = Symbol('modal');
    openModals.push(me);
    const isTop = () => openModals[openModals.length - 1] === me;

    const onKey = (event: KeyboardEvent) => {
      if (!isTop() || !node) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const active = document.activeElement;
      // En un panel flotante (la lista de un selector) el propio panel maneja el teclado.
      if (active instanceof Element && active.closest(`[${FLOATING_PANEL_ATTR}]`)) return;
      const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        node.focus();
        return;
      }
      const outside = !(active instanceof Node) || !node.contains(active) || active === node;
      if (outside) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      openModals.splice(openModals.indexOf(me), 1);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [panel]);
}
