import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertIcon, CheckIcon, CloseIcon } from './Icons';

type ToastKind = 'success' | 'error';
interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

const ToastContext = createContext<(kind: ToastKind, message: string) => void>(() => undefined);

export const useToast = () => useContext(ToastContext);

/**
 * B-26 de AUDITORIA.md: un aviso de ERROR dura el doble, se anuncia de inmediato (role="alert") y se puede cerrar; uno de éxito
 * se anuncia sin interrumpir (role="status").
 */
const VISIBLE_MS: Record<ToastKind, number> = { success: 5000, error: 10_000 };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const push = useCallback((kind: ToastKind, message: string) => {
    const id = nextId.current++;
    setItems((list) => [...list, { id, kind, message }]);
    window.setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), VISIBLE_MS[kind]);
  }, []);

  const value = useMemo(() => push, [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Above a bottom bar when there is one (--bottom-bar), so a notice never covers its buttons. */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--bottom-bar,0px)+1rem)] z-[60] flex flex-col items-center gap-2 px-4">
        {items.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={`animate-pop-in pointer-events-auto flex max-w-md items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-pop ${
              t.kind === 'success' ? 'border-ok/40 bg-surface text-text' : 'border-danger/40 bg-surface text-text'
            }`}
          >
            <span className={t.kind === 'success' ? 'text-ok' : 'text-danger'}>{t.kind === 'success' ? <CheckIcon /> : <AlertIcon />}</span>
            {t.message}
            {t.kind === 'error' && (
              <button
                type="button"
                className="btn btn-ghost !min-h-8 !px-1.5"
                aria-label="Cerrar aviso"
                onClick={() => setItems((list) => list.filter((item) => item.id !== t.id))}
              >
                <CloseIcon size={16} />
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
