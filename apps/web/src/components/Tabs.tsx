import type { KeyboardEvent, ReactNode } from 'react';

export interface TabItem {
  id: string;
  label: string;
  badge?: ReactNode;
}

interface Props {
  tabs: readonly TabItem[];
  active: string;
  onChange: (id: string) => void;
  label: string;
  /** Prefix used to link each tab with its panel (aria-controls). */
  idPrefix: string;
}

/**
 * El contenido de la pestaña activa, unido a su pestaña (B-26 de AUDITORIA.md: antes algunas pestañas apuntaban con
 * aria-controls a un panel que no existía). Va justo debajo de <Tabs> con el mismo `idPrefix`.
 */
export function TabPanel({ idPrefix, active, children }: { idPrefix: string; active: string; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`${idPrefix}-panel-${active}`} aria-labelledby={`${idPrefix}-tab-${active}`}>
      {children}
    </div>
  );
}

/** Accessible tab bar: ← → move between tabs, Home/End jump to the first/last. */
export function Tabs({ tabs, active, onChange, label, idPrefix }: Props) {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((t) => t.id === active);
    const target =
      event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null;
    if (target === null) return;
    event.preventDefault();
    const next = tabs[(target + tabs.length) % tabs.length];
    if (next) {
      onChange(next.id);
      document.getElementById(`${idPrefix}-tab-${next.id}`)?.focus();
    }
  }

  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="flex gap-1 overflow-x-auto rounded-xl bg-surface-2 p-1">
      {tabs.map((t) => (
        <button
          key={t.id}
          id={`${idPrefix}-tab-${t.id}`}
          role="tab"
          type="button"
          aria-selected={active === t.id}
          aria-controls={`${idPrefix}-panel-${t.id}`}
          tabIndex={active === t.id ? 0 : -1}
          onClick={() => onChange(t.id)}
          className={`flex shrink-0 items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${active === t.id ? 'bg-surface text-text shadow-card' : 'text-muted hover:text-text'}`}
        >
          {t.label}
          {t.badge}
        </button>
      ))}
    </div>
  );
}
