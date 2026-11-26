import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { FLOATING_PANEL_ATTR } from './useModalFocus';
import { createPortal } from 'react-dom';
import { normalizeKey } from '@maxi/shared';
import { CheckIcon, ChevronIcon, SearchIcon } from './Icons';

export interface Option {
  value: string;
  label: string;
  /** Small text on the right (e.g. how many products use it). */
  hint?: string;
  inactive?: boolean;
}

/** From this many options on, the list gets a search box. */
const SEARCH_FROM = 7;
const PANEL_MAX_HEIGHT = 340;
const GAP = 6;

interface Placement {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  up: boolean;
}

/** Where to draw the panel: under the trigger, or above it when there is no room below. */
function placeBelow(trigger: HTMLElement): Placement {
  const rect = trigger.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom - 12;
  const spaceAbove = rect.top - 12;
  const up = spaceBelow < 220 && spaceAbove > spaceBelow;
  const maxHeight = Math.min(PANEL_MAX_HEIGHT, up ? spaceAbove : spaceBelow);
  return { top: up ? rect.top - GAP : rect.bottom + GAP, left: rect.left, width: rect.width, maxHeight, up };
}

interface PanelProps {
  trigger: HTMLElement | null;
  options: readonly Option[];
  selected: ReadonlySet<string>;
  multiple: boolean;
  searchable: boolean;
  listId: string;
  footer?: ReactNode;
  onPick: (value: string) => void;
  onClose: () => void;
}

/** The floating list. It lives in <body> so a dialog's scroll area never clips it. */
function Panel({ trigger, options, selected, multiple, searchable, listId, footer, onPick, onClose }: PanelProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<Placement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const shown = useMemo(() => {
    const key = normalizeKey(query);
    return key ? options.filter((o) => normalizeKey(o.label).includes(key)) : options;
  }, [options, query]);

  useLayoutEffect(() => {
    if (!trigger) return;
    const update = () => setPlace(placeBelow(trigger));
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [trigger]);

  useEffect(() => {
    const first = options.findIndex((o) => selected.has(o.value));
    setActive(first >= 0 ? first : 0);
    // Solo cuando se abre el panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // El foco entra al buscador (o a la lista) cuando el panel YA está dibujado: se dibuja recién al conocer su posición
  // (`place`), así que antes el foco se intentaba poner cuando el panel aún no existía y se quedaba en el botón.
  const focused = useRef(false);
  useEffect(() => {
    if (!place || focused.current) return;
    focused.current = true;
    (search.current ?? list.current)?.focus();
  }, [place]);

  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !trigger?.contains(target)) onClose();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [trigger, onClose]);

  useEffect(() => setActive(0), [query]);

  useEffect(() => {
    panel.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, shown]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => Math.min(i + 1, shown.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActive(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActive(shown.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const option = shown[active];
      if (option) onPick(option.value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation(); // the dialog behind must not close
      onClose();
    } else if (event.key === 'Tab') {
      onClose();
    }
  }

  // El lector de pantalla anuncia la opción resaltada con las flechas (M-17 de AUDITORIA.md).
  const optionId = (index: number) => `${listId}-opcion-${index}`;
  const activeId = shown[active] ? optionId(active) : undefined;

  if (!place) return null;
  return createPortal(
    <div
      ref={panel}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      {...{ [FLOATING_PANEL_ATTR]: true }}
      style={{
        position: 'fixed',
        left: place.left,
        minWidth: place.width,
        maxWidth: 'min(92vw, 28rem)',
        maxHeight: place.maxHeight,
        ...(place.up ? { bottom: window.innerHeight - place.top } : { top: place.top }),
      }}
      className="animate-pop-in z-[70] flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-pop outline-none"
    >
      {searchable && (
        <div className="relative border-b border-line p-2">
          <span className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-muted">
            <SearchIcon size={16} />
          </span>
          <input
            ref={search}
            type="search"
            className="input !min-h-9 !pl-9"
            placeholder="Buscar…"
            aria-label="Buscar en la lista"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls={listId}
            aria-activedescendant={activeId}
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}
      <ul
        ref={list}
        id={listId}
        role="listbox"
        tabIndex={-1}
        aria-multiselectable={multiple || undefined}
        aria-activedescendant={searchable ? undefined : activeId}
        className="min-h-0 flex-1 overflow-y-auto p-1.5 outline-none"
      >
        {shown.map((option, index) => {
          const isSelected = selected.has(option.value);
          return (
            <li
              key={option.value || '__empty__'}
              id={optionId(index)}
              role="option"
              aria-selected={isSelected}
              data-index={index}
              onMouseEnter={() => setActive(index)}
              onClick={() => onPick(option.value)}
              className={`flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm ${index === active ? 'bg-accent-soft' : ''} ${isSelected ? 'font-semibold' : ''} ${option.inactive ? 'text-muted' : ''}`}
            >
              {multiple ? (
                <span
                  className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${isSelected ? 'border-primary bg-primary text-white' : 'border-input-line'}`}
                >
                  {isSelected && <CheckIcon size={12} />}
                </span>
              ) : (
                <span className="w-4 shrink-0 text-accent">{isSelected && <CheckIcon size={16} />}</span>
              )}
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              {option.inactive && <span className="badge bg-surface-2 !text-[11px] text-muted">Inactivo</span>}
              {option.hint && <span className="tabular shrink-0 text-xs text-muted">{option.hint}</span>}
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-3 py-5 text-center text-sm text-muted">Sin resultados</li>}
      </ul>
      {footer && <div className="border-t border-line bg-surface-2/50 px-3 py-2 text-xs text-muted">{footer}</div>}
    </div>,
    document.body,
  );
}

interface CommonProps {
  id: string;
  options: readonly Option[];
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  /** Text under the list, e.g. where to add a missing item. */
  footer?: ReactNode;
  'aria-label'?: string;
  'data-autofocus'?: boolean;
}

function useOpen() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);
  return { open, setOpen, trigger, close };
}

function onTriggerKey(event: KeyboardEvent, open: () => void) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    open();
  }
}

const TRIGGER = 'input flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60';

/** A dropdown list that looks the same in every screen. With many options it gets a search box. */
export function Select({
  id,
  options,
  value,
  onChange,
  placeholder = 'Elige una opción…',
  emptyLabel,
  disabled,
  invalid,
  className = '',
  footer,
  searchable,
  ...aria
}: CommonProps & { value: string; onChange: (value: string) => void; emptyLabel?: string; searchable?: boolean }) {
  const { open, setOpen, trigger, close } = useOpen();
  const listId = useId();
  const all = useMemo(() => (emptyLabel ? [{ value: '', label: emptyLabel }, ...options] : options), [emptyLabel, options]);
  const current = options.find((o) => o.value === value);

  return (
    <>
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        className={`${TRIGGER} ${className}`}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => onTriggerKey(e, () => setOpen(true))}
        {...aria}
      >
        <span className={`min-w-0 flex-1 truncate ${current ? '' : 'text-muted'}`}>
          {current ? current.label : emptyLabel && value === '' ? emptyLabel : placeholder}
        </span>
        <ChevronIcon direction="down" size={16} className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <Panel
          trigger={trigger.current}
          options={all}
          selected={new Set([value])}
          multiple={false}
          searchable={searchable ?? all.length >= SEARCH_FROM}
          listId={listId}
          footer={footer}
          onPick={(v) => {
            onChange(v);
            close();
          }}
          onClose={close}
        />
      )}
    </>
  );
}

/** Pick several items from a list (e.g. the locations of a product). */
export function MultiSelect({
  id,
  options,
  value,
  onChange,
  placeholder = 'Elige una o varias…',
  disabled,
  invalid,
  className = '',
  footer,
  ...aria
}: CommonProps & { value: readonly string[]; onChange: (value: string[]) => void }) {
  const { open, setOpen, trigger, close } = useOpen();
  const listId = useId();
  const chosen = options.filter((o) => value.includes(o.value));

  function toggle(v: string) {
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  }

  return (
    <>
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        className={`${TRIGGER} ${className}`}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => onTriggerKey(e, () => setOpen(true))}
        {...aria}
      >
        <span className="flex min-w-0 flex-1 flex-wrap gap-1">
          {chosen.length === 0 ? (
            <span className="text-muted">{placeholder}</span>
          ) : (
            chosen.map((o) => (
              <span key={o.value} className="rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">
                {o.label}
              </span>
            ))
          )}
        </span>
        <ChevronIcon direction="down" size={16} className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <Panel
          trigger={trigger.current}
          options={options}
          selected={new Set(value)}
          multiple
          searchable={options.length >= SEARCH_FROM}
          listId={listId}
          footer={
            <div className="flex items-center justify-between gap-3">
              <span>{footer}</span>
              <span className="flex shrink-0 gap-3">
                {value.length > 0 && (
                  <button type="button" className="font-semibold text-accent underline" onClick={() => onChange([])}>
                    Quitar todo
                  </button>
                )}
                <button type="button" className="font-semibold text-accent underline" onClick={close}>
                  Listo
                </button>
              </span>
            </div>
          }
          onPick={toggle}
          onClose={close}
        />
      )}
    </>
  );
}
