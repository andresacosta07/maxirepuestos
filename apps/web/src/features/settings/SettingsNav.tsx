import type { ReactNode } from 'react';
import { ICON_TILE, ICON_TILE_ACTIVE, ICON_TILE_IDLE, ROW_ACTIVE } from '../../components/Sidebar';

export interface SettingsSection<Id extends string> {
  title: string;
  items: ReadonlyArray<{ id: Id; label: string; icon: ReactNode }>;
}

interface Props<Id extends string> {
  sections: ReadonlyArray<SettingsSection<Id>>;
  active: Id;
  onChange: (id: Id) => void;
}

/**
 * Configuración's own menu, grouped by what each part is for. The group titles are quiet labels with a divider (they do not look like
 * options); every option has its icon and a clear hover, and the chosen one is filled. A click on a title still works: it opens the
 * group's first option. On phones it is a single selector.
 */
export function SettingsNav<Id extends string>({ sections, active, onChange }: Props<Id>) {
  return (
    <>
      <label className="block lg:hidden">
        <span className="sr-only">Sección de configuración</span>
        <select className="input" value={active} onChange={(e) => onChange(e.target.value as Id)}>
          {sections.map((section) => (
            <optgroup key={section.title} label={section.title}>
              {section.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>

      <nav aria-label="Secciones de configuración" className="card hidden space-y-4 p-2.5 lg:block">
        {sections.map((section) => {
          const first = section.items[0];
          return (
            <div key={section.title}>
              <button
                type="button"
                tabIndex={-1}
                onClick={() => first && onChange(first.id)}
                className="flex w-full cursor-default items-center gap-2 px-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted/80"
              >
                {section.title}
                <span aria-hidden="true" className="h-px flex-1 bg-line" />
              </button>
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const selected = item.id === active;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onChange(item.id)}
                        aria-current={selected ? 'page' : undefined}
                        className={`group flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left text-sm transition-colors ${
                          selected ? ROW_ACTIVE : 'text-text/80 hover:bg-surface-2 hover:text-text'
                        }`}
                      >
                        <span className={`${ICON_TILE} ${selected ? ICON_TILE_ACTIVE : ICON_TILE_IDLE}`}>{item.icon}</span>
                        {item.label}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
    </>
  );
}
