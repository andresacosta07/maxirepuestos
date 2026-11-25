import { SALE_STATUS_LABELS, formatCop } from '@maxi/shared';
import { useState } from 'react';
import { Dialog } from '../../components/Dialog';
import { CheckIcon } from '../../components/Icons';
import { SaleReceiptDialog } from './SaleReceiptDialog';
import type { SaleResult } from './salesQueries';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular font-medium">{value}</dd>
    </div>
  );
}

/** Confirmation after saving: the consecutive, what was charged and what is still owed. */
export function SaleDone({ sale, onClose }: { sale: SaleResult; onClose: () => void }) {
  const [receipt, setReceipt] = useState(false);
  if (receipt) return <SaleReceiptDialog saleId={sale.id} onClose={() => setReceipt(false)} />;
  return (
    <Dialog
      title={`Venta ${sale.code} registrada`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={() => setReceipt(true)}>
            Ver comprobante
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose} data-autofocus>
            Nueva venta
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-ok-soft text-ok">
            <CheckIcon size={24} />
          </span>
          <div>
            <p className="text-lg font-semibold">{sale.code}</p>
            <p className={`text-sm font-medium ${sale.balance > 0 ? 'text-warn' : 'text-ok'}`}>{SALE_STATUS_LABELS[sale.status]}</p>
          </div>
        </div>
        <dl className="space-y-1 rounded-xl bg-surface-2 px-4 py-3 text-sm">
          <Row label="Total" value={formatCop(sale.total)} />
          <Row label="Pagado" value={formatCop(sale.paidTotal)} />
          {sale.balance > 0 && <Row label="Saldo pendiente" value={formatCop(sale.balance)} />}
          {sale.laborTotal > 0 && <Row label={`Mecánico${sale.mechanic ? ` (${sale.mechanic.name})` : ''}`} value={formatCop(sale.mechanicTotal)} />}
        </dl>
        {sale.customerName && (
          <p className="text-sm text-muted">
            {sale.customerName}
            {sale.vehiclePlate && ` · ${sale.vehiclePlate}`}
            {sale.vehicleModel && ` · ${sale.vehicleModel}`}
          </p>
        )}
      </div>
    </Dialog>
  );
}
