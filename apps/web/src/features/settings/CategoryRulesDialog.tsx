import { useState } from 'react';
import { Dialog } from '../../components/Dialog';
import { useToast } from '../../components/Toast';
import { useCatalogAction } from '../../lib/queries';

interface Props {
  category: { id: string; name: string; requiresPosition: boolean; requiresSide: boolean };
  onClose: () => void;
}

/** Says whether the products of a category must have a position and/or a side (the product forms then ask for them). */
export function CategoryRulesDialog({ category, onClose }: Props) {
  const [position, setPosition] = useState(category.requiresPosition);
  const [side, setSide] = useState(category.requiresSide);
  const { update } = useCatalogAction();
  const toast = useToast();
  const changed = position !== category.requiresPosition || side !== category.requiresSide;

  function save() {
    update.mutate(
      { kind: 'categories', id: category.id, body: { requiresPosition: position, requiresSide: side } },
      {
        onSuccess: () => {
          toast('success', 'Guardado');
          onClose();
        },
      },
    );
  }

  const check = (id: string, checked: boolean, onChange: (v: boolean) => void, title: string, help: string) => (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3">
      <input id={id} type="checkbox" className="mt-1 h-4 w-4 accent-[var(--color-primary)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block font-semibold">{title}</span>
        <span className="text-sm text-muted">{help}</span>
      </span>
    </label>
  );

  return (
    <Dialog
      title={`Posición y lado · ${category.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={!changed || update.isPending}>
            {update.isPending ? 'Guardando…' : 'Guardar'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-muted">
          Marca lo que debe tener todo producto nuevo de esta categoría. Si no aplica (por ejemplo, filtros o aceites), déjalo sin marcar.
        </p>
        {check('cr-position', position, setPosition, 'Exigir la posición', 'Delantera, trasera… Es obligatoria al crear un producto de esta categoría.')}
        {check('cr-side', side, setSide, 'Exigir el lado', 'IZQ, DER… Es obligatorio al crear un producto de esta categoría.')}
        <p className="text-xs text-muted">Los productos que ya existen no se modifican.</p>
        {update.isError && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {update.error.message}
          </p>
        )}
      </div>
    </Dialog>
  );
}
