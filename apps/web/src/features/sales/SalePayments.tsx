import { formatCop } from '@maxi/shared';
import { CloseIcon } from '../../components/Icons';
import { MoneyInput } from '../../components/MoneyInput';
import type { DraftPayment } from './saleDraft';
import type { SaleOptions } from './salesQueries';

interface Props {
  accounts: SaleOptions['accounts'];
  payments: DraftPayment[];
  total: number;
  balance: number;
  onPay: (accountId: string) => void;
  onAmount: (key: string, amount: number) => void;
  onRemove: (key: string) => void;
}

/** How the customer pays: one tap per account fills what is still owed; several accounts = a mixed payment. Less than the total = credit. */
export function SalePayments({ accounts, payments, total, balance, onPay, onAmount, onRemove }: Props) {
  const nameOf = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'Cuenta';
  return (
    <div className="space-y-3">
      {balance > 0 && total > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Registrar un pago">
          {accounts.map((a) => (
            <button key={a.id} type="button" className="btn btn-secondary !min-h-9 text-sm" onClick={() => onPay(a.id)}>
              Pagar con {a.name}
            </button>
          ))}
        </div>
      )}

      {payments.length > 0 && (
        <ul className="space-y-2" aria-label="Pagos de la venta">
          {payments.map((p) => (
            <li key={p.key} className="flex items-center gap-3">
              <span className="min-w-28 text-sm font-semibold">{nameOf(p.accountId)}</span>
              <MoneyInput
                className="max-w-48"
                aria-label={`Valor pagado con ${nameOf(p.accountId)}`}
                value={p.amount > 0 ? String(p.amount) : ''}
                onChange={(digits) => onAmount(p.key, digits === '' ? 0 : Number(digits))}
              />
              <button
                type="button"
                className="btn btn-ghost !min-h-8 !px-2 text-danger"
                onClick={() => onRemove(p.key)}
                aria-label={`Quitar el pago de ${nameOf(p.accountId)}`}
              >
                <CloseIcon size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {total > 0 && (
        <p className={`rounded-lg px-3 py-2 text-sm ${balance > 0 ? 'bg-warn-soft text-warn' : 'bg-ok-soft text-ok'}`} role="status">
          {balance > 0 ? `Saldo pendiente: ${formatCop(balance)}. La venta quedará abierta (a crédito) hasta que se pague completa.` : 'Pagada completa.'}
        </p>
      )}
    </div>
  );
}
