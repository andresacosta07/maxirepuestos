import { useMemo, type ReactNode } from 'react';
import { MultiSelect, Select, type Option } from './Select';

interface Item {
  id: string;
  name: string;
  isActive?: boolean;
}

const ADD_IN_SETTINGS = 'Para agregar uno nuevo, ve a Configuración.';

function Label({ id, text, required, tip }: { id: string; text: string; required?: boolean; tip?: ReactNode }) {
  return (
    <label htmlFor={id} className="mb-1 flex items-center text-sm font-semibold">
      {text}&nbsp;
      {required ? (
        <span className="text-danger" aria-hidden="true">
          *
        </span>
      ) : (
        <span className="font-normal text-muted">(opcional)</span>
      )}
      {tip}
    </label>
  );
}

/** Active items, plus the selected ones even if they were deactivated later (the product keeps them). */
function toOptions(items: readonly Item[], selected: readonly string[]): Option[] {
  return items
    .filter((i) => i.isActive !== false || selected.includes(i.id))
    .map((i) => ({ value: i.id, label: i.name, inactive: i.isActive === false }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es'));
}

interface Props {
  id: string;
  label: string;
  items: readonly Item[];
  required?: boolean;
  tip?: ReactNode;
  help?: string;
}

/** A list chosen from the lists of Configuración (brand, supplier, position, side…). New items are added only there. */
export function CatalogSelect({
  id,
  label,
  items,
  value,
  onChange,
  required,
  emptyLabel = 'Sin elegir',
  tip,
  help,
}: Props & { value: string; onChange: (id: string) => void; emptyLabel?: string }) {
  const options = useMemo(() => toOptions(items, [value]), [items, value]);
  return (
    <div>
      <Label id={id} text={label} required={required} tip={tip} />
      <Select
        id={id}
        options={options}
        value={value}
        onChange={onChange}
        placeholder="Elige una opción…"
        emptyLabel={required ? undefined : emptyLabel}
        footer={ADD_IN_SETTINGS}
      />
      {help && <p className="mt-1 text-xs text-muted">{help}</p>}
    </div>
  );
}

/** Same, but several items can be chosen (the locations of a product). */
export function CatalogMultiSelect({
  id,
  label,
  items,
  value,
  onChange,
  required,
  tip,
  help,
  placeholder,
}: Props & { value: readonly string[]; onChange: (ids: string[]) => void; placeholder?: string }) {
  const options = useMemo(() => toOptions(items, value), [items, value]);
  return (
    <div>
      <Label id={id} text={label} required={required} tip={tip} />
      <MultiSelect id={id} options={options} value={value} onChange={onChange} placeholder={placeholder} footer={ADD_IN_SETTINGS} />
      {help && <p className="mt-1 text-xs text-muted">{help}</p>}
    </div>
  );
}
