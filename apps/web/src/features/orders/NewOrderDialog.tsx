import { useState } from 'react';
import { Dialog } from '../../components/Dialog';
import { Select } from '../../components/Select';
import type { Supplier } from '../../lib/types';

interface Props {
  suppliers: readonly Supplier[];
  onChoose: (supplier: Supplier) => void;
  onClose: () => void;
}

/**
 * «+ Nuevo pedido» (2026-12-09, decisión del usuario): se puede pedir CUALQUIER producto, esté o no en «Por pedir». Primero se elige
 * el proveedor (cada producto es de uno solo) y luego, en el borrador, se buscan y agregan sus productos.
 */
export function NewOrderDialog({ suppliers, onChoose, onClose }: Props) {
  const [supplierId, setSupplierId] = useState('');
  const supplier = suppliers.find((s) => s.id === supplierId);
  return (
    <Dialog
      title="Nuevo pedido"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn btn-primary" disabled={!supplier} onClick={() => supplier && onChoose(supplier)}>
            Continuar
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-muted">
          Elige a quién le vas a pedir. Luego podrás buscar y agregar cualquiera de sus productos, aunque no estén en «Por pedir».
        </p>
        <label htmlFor="new-order-supplier" className="block text-sm font-semibold">
          Proveedor
        </label>
        <Select
          id="new-order-supplier"
          options={suppliers.map((s) => ({ value: s.id, label: s.name, hint: s.prepaid ? 'De contado' : undefined }))}
          value={supplierId}
          onChange={setSupplierId}
          placeholder="Elige el proveedor…"
          searchable
          data-autofocus
        />
      </div>
    </Dialog>
  );
}
