import { Select, type Option } from './Select';

/** Las listas del sistema como opciones de un selector (las desactivadas se ven atenuadas). */
export const toOptions = (items: ReadonlyArray<{ id: string; name: string; isActive?: boolean }> | undefined): Option[] =>
  (items ?? []).map((i) => ({ value: i.id, label: i.name, inactive: i.isActive === false }));

interface Props {
  id: string;
  /** Lo que lee el lector de pantalla (la etiqueta no se ve). */
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly Option[];
  /** La opción «todos» (p. ej. «Todas las marcas»). */
  allLabel?: string;
}

/** Un filtro de lista (estado, categoría, marca…) con buscador. B-20 de AUDITORIA.md: común a Inventario, Ventas y la venta actual. */
export function FilterSelect({ id, label, value, onChange, options, allLabel }: Props) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Select id={id} options={options} value={value} onChange={onChange} emptyLabel={allLabel} />
    </div>
  );
}
