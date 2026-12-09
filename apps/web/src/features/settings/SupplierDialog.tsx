import { useState, type FormEvent } from 'react';
import { supplierCreateSchema, toUpper } from '@maxi/shared';
import { Dialog } from '../../components/Dialog';
import { useToast } from '../../components/Toast';
import { useCatalogAction } from '../../lib/queries';
import type { Supplier } from '../../lib/types';

interface Props {
  /** The supplier being edited; omit to create a new one. */
  supplier?: Supplier;
  onClose: () => void;
}

type FieldName = 'name' | 'email' | 'phone' | 'contactName';

const FIELDS: ReadonlyArray<{ key: FieldName; label: string; type: string; placeholder: string; autoComplete?: string }> = [
  { key: 'name', label: 'Nombre del proveedor', type: 'text', placeholder: 'Ej. ABIN' },
  { key: 'contactName', label: 'Representante', type: 'text', placeholder: 'Quién atiende los pedidos' },
  { key: 'phone', label: 'Teléfono', type: 'tel', placeholder: 'Ej. 300 123 4567' },
  { key: 'email', label: 'Correo electrónico', type: 'email', placeholder: 'ventas@proveedor.com' },
];

/** Create or edit a supplier. The four data are required (they are used to send the orders). */
export function SupplierDialog({ supplier, onClose }: Props) {
  const [values, setValues] = useState<Record<FieldName, string>>({
    name: supplier?.name ?? '',
    email: supplier?.email ?? '',
    phone: supplier?.phone ?? '',
    contactName: supplier?.contactName ?? '',
  });
  // De contado (2026-12-09): el proveedor no da crédito; sus pedidos se pagan al hacerlos.
  const [prepaid, setPrepaid] = useState(supplier?.prepaid ?? false);
  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({});
  const { create, update } = useCatalogAction();
  const toast = useToast();
  const mutation = supplier ? update : create;

  const parsed = supplierCreateSchema.safeParse({ ...values, prepaid });
  const errors: Partial<Record<FieldName, string>> = {};
  if (!parsed.success) for (const issue of parsed.error.issues) errors[issue.path[0] as FieldName] ??= issue.message;
  const shownError = (key: FieldName): string | undefined => (touched[key] ? errors[key] : undefined);

  function submit(event: FormEvent) {
    event.preventDefault();
    setTouched({ name: true, email: true, phone: true, contactName: true });
    if (!parsed.success || mutation.isPending) return;
    const done = () => {
      toast('success', supplier ? 'Proveedor actualizado' : 'Proveedor creado');
      onClose();
    };
    if (supplier) update.mutate({ kind: 'suppliers', id: supplier.id, body: parsed.data }, { onSuccess: done });
    else create.mutate({ kind: 'suppliers', body: parsed.data }, { onSuccess: done });
  }

  return (
    <Dialog
      title={supplier ? 'Editar proveedor' : 'Nuevo proveedor'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form="supplier-form" className="btn btn-primary" disabled={mutation.isPending}>
            {mutation.isPending ? 'Guardando…' : 'Guardar'}
          </button>
        </>
      }
    >
      <form id="supplier-form" onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-sm text-muted">Todos los datos son obligatorios: con ellos podrás enviar los pedidos por WhatsApp o correo.</p>
        {FIELDS.map((f) => {
          const error = shownError(f.key);
          return (
            <div key={f.key}>
              <label htmlFor={`sp-${f.key}`} className="mb-1 block text-sm font-semibold">
                {f.label}{' '}
                <span className="text-danger" aria-hidden="true">
                  *
                </span>
              </label>
              <input
                id={`sp-${f.key}`}
                className="input"
                type={f.type}
                value={values[f.key]}
                placeholder={f.placeholder}
                maxLength={f.key === 'email' ? 120 : 80}
                autoComplete="off"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `sp-${f.key}-error` : undefined}
                data-autofocus={f.key === 'name' || undefined}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: f.key === 'name' ? toUpper(e.target.value) : e.target.value }))}
                onBlur={() => setTouched((t) => ({ ...t, [f.key]: true }))}
              />
              {error && (
                <p id={`sp-${f.key}-error`} role="alert" className="mt-1 text-xs font-medium text-danger">
                  {error}
                </p>
              )}
            </div>
          );
        })}
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface-2/50 px-3 py-3">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-primary)]" checked={prepaid} onChange={(e) => setPrepaid(e.target.checked)} />
          <span className="text-sm">
            <span className="block font-semibold">Se paga de contado (no nos da crédito)</span>
            <span className="block text-muted">Al hacerle un pedido se registra su factura y se puede pagar de una vez, antes de que llegue la mercancía.</span>
          </span>
        </label>
        {mutation.isError && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {mutation.error.message}
          </p>
        )}
      </form>
    </Dialog>
  );
}
