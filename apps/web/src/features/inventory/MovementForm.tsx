import { useState, type FormEvent } from 'react';
import { MANUAL_MOVEMENT_TYPES, MOVEMENT_TYPE_LABELS, ORDER_STATUS_LABELS, formatOrderCode } from '@maxi/shared';
import { MoneyInput } from '../../components/MoneyInput';
import { useToast } from '../../components/Toast';
import { useRegisterMovement, useRules, type MovementInput } from '../../lib/queries';
import { arrivalMessage, arrivalPreview, type ArrivalItem } from '../orders/arrivalPrice';

type MovementType = MovementInput['type'];

const HINTS: Record<MovementType, string> = {
  IN: 'Llegó mercancía (compra a proveedor, devolución). Entra como un lote nuevo con su precio bruto. Si el producto tiene pedidos abiertos, la entrada se asigna al más antiguo y suma su valor (a ese costo) a la factura del proveedor en Cuentas por pagar.',
  OUT: 'Salió mercancía (venta, uso en el taller).',
  ADJUST_IN: 'Corrección: había más de lo registrado.',
  ADJUST_OUT: 'Corrección: había menos de lo registrado (daño, pérdida).',
};

const REASONS: Record<MovementType, string[]> = {
  IN: ['Compra a proveedor', 'Devolución de cliente'],
  OUT: ['Venta mostrador', 'Uso en el taller'],
  ADJUST_IN: ['Conteo físico'],
  ADJUST_OUT: ['Conteo físico', 'Daño o merma'],
};

interface Props {
  productId: string;
  currentStock: number;
  /** Para el precio bruto de una entrada y el aviso de qué pasa con el precio de venta (lotes, 2026-12-11). */
  arrival: ArrivalItem;
}

export function MovementForm({ productId, currentStock, arrival }: Props) {
  const [type, setType] = useState<MovementType>('IN');
  const [quantity, setQuantity] = useState('1');
  // The most common reason is filled in (editable): the button must not look dead because of an empty field.
  const [reason, setReason] = useState(REASONS.IN[0] ?? '');
  const defaultCost = arrival.currentCostGross === null ? '' : String(arrival.currentCostGross);
  const [costGross, setCostGross] = useState(defaultCost);
  const mutation = useRegisterMovement();
  const toast = useToast();
  const rules = useRules();

  const amount = Number(quantity);
  const validAmount = Number.isInteger(amount) && amount > 0;
  const isOut = type === 'OUT' || type === 'ADJUST_OUT';
  const resulting = validAmount ? currentStock + (isOut ? -amount : amount) : null;
  const wouldGoNegative = resulting !== null && resulting < 0;
  const validCost = type !== 'IN' || costGross === '' || Number(costGross) > 0;
  const canSubmit = validAmount && validCost && reason.trim().length > 0 && !wouldGoNegative && !mutation.isPending;
  const preview = type === 'IN' && costGross !== '' ? arrivalPreview(rules.data, arrival, Number(costGross)) : null;

  /** Switching the type changes the suggested reason, unless the person already wrote their own. */
  function changeType(next: MovementType) {
    const wroteOwn = reason.trim() !== '' && !REASONS[type].includes(reason);
    setType(next);
    if (!wroteOwn) setReason(REASONS[next][0] ?? '');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    mutation.mutate(
      { productId, type, quantity: amount, reason: reason.trim(), ...(type === 'IN' && costGross !== '' && { costGross: Number(costGross) }) },
      {
        onSuccess: (result) => {
          const orders = result.receivedAgainst.map((r) => `${formatOrderCode(r.orderNumber)} (${ORDER_STATUS_LABELS[r.status].toLowerCase()})`).join(', ');
          toast(
            'success',
            orders ? `Entrada registrada y asignada al pedido ${orders}. Su factura (valor estimado) quedó en Cuentas por pagar.` : 'Movimiento registrado',
          );
          setQuantity('1');
          setReason(REASONS[type][0] ?? '');
          setCostGross(defaultCost);
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">¿Qué pasó?</legend>
        <div className="grid grid-cols-2 gap-2">
          {MANUAL_MOVEMENT_TYPES.map((t) => (
            <label
              key={t}
              className={`cursor-pointer rounded-xl border px-3 py-2 text-sm font-medium transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${
                type === t ? 'border-accent bg-accent-soft text-text' : 'border-line hover:border-muted'
              }`}
            >
              <input type="radio" name="movement-type" value={t} checked={type === t} onChange={() => changeType(t)} className="sr-only" />
              {MOVEMENT_TYPE_LABELS[t]}
            </label>
          ))}
        </div>
        <p className="mt-2 text-sm text-muted">{HINTS[type]}</p>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <div>
          <label htmlFor="mv-qty" className="mb-1 block text-sm font-semibold">
            Cantidad
          </label>
          <input
            id="mv-qty"
            className="input tabular"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            aria-invalid={!validAmount}
          />
        </div>
        <div>
          <label htmlFor="mv-reason" className="mb-1 block text-sm font-semibold">
            Motivo <span className="font-normal text-muted">(obligatorio)</span>
          </label>
          <input
            id="mv-reason"
            className="input"
            type="text"
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ej. Compra a proveedor"
          />
        </div>
      </div>

      {type === 'IN' && (
        <div>
          <label htmlFor="mv-cost" className="mb-1 block text-sm font-semibold">
            Precio bruto por unidad <span className="font-normal text-muted">(el «valor unitario» de la factura, antes del descuento)</span>
          </label>
          <MoneyInput id="mv-cost" className="sm:!w-48" value={costGross} onChange={setCostGross} />
          {preview && (
            <p className={`mt-1 text-sm ${preview.effect === 'same' ? 'text-muted' : 'font-semibold text-warn'}`}>{arrivalMessage(preview, arrival)}</p>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2" aria-label="Motivos frecuentes">
        {REASONS[type].map((r) => (
          <button key={r} type="button" onClick={() => setReason(r)} className="badge bg-surface-2 text-muted hover:text-text">
            {r}
          </button>
        ))}
      </div>

      <p className={`text-sm ${wouldGoNegative ? 'font-semibold text-danger' : 'text-muted'}`} aria-live="polite">
        {wouldGoNegative
          ? `No se puede: solo hay ${currentStock} en stock.`
          : resulting !== null
            ? `Stock actual ${currentStock} → quedará en ${resulting}.`
            : 'Escribe una cantidad entera mayor a 0.'}
      </p>

      {reason.trim() === '' && (
        <p className="text-sm font-medium text-warn">Escribe el motivo del movimiento (o toca uno de los motivos frecuentes) para poder registrarlo.</p>
      )}

      {mutation.isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
          {mutation.error.message}
        </p>
      )}

      <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={!canSubmit}>
        {mutation.isPending ? 'Guardando…' : 'Registrar movimiento'}
      </button>
    </form>
  );
}
