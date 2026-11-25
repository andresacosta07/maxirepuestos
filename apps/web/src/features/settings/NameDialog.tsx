import { useState, type FormEvent } from 'react';
import { toUpper } from '@maxi/shared';
import { Dialog } from '../../components/Dialog';
import { useToast } from '../../components/Toast';
import { useCatalogAction, type CatalogKind } from '../../lib/queries';

interface Props {
  kind: CatalogKind;
  /** "categoría", "proveedor"… used in the texts. */
  noun: string;
  /** Title when creating ("Nueva categoría", "Nuevo proveedor"). */
  newTitle: string;
  /** The item being renamed; omit to create a new one. */
  item?: { id: string; name: string };
  onClose: () => void;
}

/** Create or rename an item of a parametric list. A category also needs its SKU prefix when created. */
export function NameDialog({ kind, noun, newTitle, item, onClose }: Props) {
  const [name, setName] = useState(item?.name ?? '');
  const [prefix, setPrefix] = useState('');
  const { create, update } = useCatalogAction();
  const toast = useToast();
  const isLocation = kind === 'locations';
  const needsPrefix = kind === 'categories' && !item;
  const mutation = item ? update : create;

  const cleanPrefix = prefix.trim().toUpperCase();
  const valid = name.trim().length > 0 && (!needsPrefix || /^[A-Z]{2,5}$/.test(cleanPrefix)) && name.trim() !== (item?.name ?? '');

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || mutation.isPending) return;
    const done = () => {
      toast('success', item ? 'Nombre actualizado' : 'Guardado en la lista');
      onClose();
    };
    if (item) update.mutate({ kind, id: item.id, body: { name: name.trim() } }, { onSuccess: done });
    else
      create.mutate(
        { kind, body: isLocation ? { code: name.trim() } : { name: name.trim(), ...(needsPrefix && { skuPrefix: cleanPrefix }) } },
        { onSuccess: done },
      );
  }

  const label = isLocation ? 'Código' : 'Nombre';
  return (
    <Dialog
      title={item ? `Renombrar ${noun}` : newTitle}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form="name-form" className="btn btn-primary" disabled={!valid || mutation.isPending}>
            {mutation.isPending ? 'Guardando…' : 'Guardar'}
          </button>
        </>
      }
    >
      <form id="name-form" onSubmit={submit} className="space-y-4" noValidate>
        <div>
          <label htmlFor="nd-name" className="mb-1 block text-sm font-semibold">
            {label}
          </label>
          <input
            id="nd-name"
            className="input"
            value={name}
            maxLength={isLocation ? 30 : 80}
            onChange={(e) => setName(toUpper(e.target.value))}
            data-autofocus
          />
        </div>
        {needsPrefix && (
          <div>
            <label htmlFor="nd-prefix" className="mb-1 block text-sm font-semibold">
              Prefijo del SKU
            </label>
            <input
              id="nd-prefix"
              className="input uppercase sm:max-w-[10rem]"
              value={prefix}
              maxLength={5}
              onChange={(e) => setPrefix(e.target.value)}
              placeholder="Ej. AMO"
            />
            <p className="mt-1 text-xs text-muted">
              De 2 a 5 letras. Los productos de esta categoría se numerarán así: {cleanPrefix || 'AMO'}-000001. No se puede cambiar después.
            </p>
          </div>
        )}
        {item && <p className="text-xs text-muted">Al renombrar, todos los productos que lo usan muestran el nombre nuevo.</p>}
        {mutation.isError && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {mutation.error.message}
          </p>
        )}
      </form>
    </Dialog>
  );
}
