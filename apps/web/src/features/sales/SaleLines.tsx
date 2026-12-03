import { SALE_LINE_LABELS, formatCop, splitLabor, toUpper, type CostBreakdown } from '@maxi/shared';
import { CloseIcon } from '../../components/Icons';
import { MoneyInput } from '../../components/MoneyInput';
import { QuantityInput } from './QuantityInput';
import { useUser } from '../../lib/auth';
import { formatPct } from '../../lib/format';
import { lineTotalOf } from './saleDraft';
import type { DraftLine, LinePatch } from './saleDraft';
import type { PriceCheck } from './salesQueries';

interface Props {
  lines: DraftLine[];
  checks: Map<string, PriceCheck | undefined>;
  errors: Record<string, string>;
  /** Las cuentas activas: de cuál salió la plata de un repuesto comprado por fuera. */
  accounts: Array<{ id: string; name: string }>;
  onChange: (key: string, patch: LinePatch) => void;
  onRemove: (key: string) => void;
}

/** Lo que gana el taller con un repuesto comprado por fuera (venta − compra): verde con ganancia; sin ganancia, neutro; con pérdida, aviso. */
function OutsideHint({ line }: { line: DraftLine }) {
  const isAdmin = useUser().role === 'ADMIN';
  const cost = line.unitCost ?? 0;
  if (cost <= 0 || line.unitPrice <= 0) return null;
  const profit = (line.unitPrice - cost) * line.quantity;
  if (profit > 0) return <p className="mt-1 text-xs font-semibold text-ok">Ganancia del taller: {formatCop(profit)}</p>;
  if (profit === 0) return <p className="mt-1 text-xs text-muted">Se vende por lo mismo que costó: sin ganancia.</p>;
  return isAdmin ? (
    <p className="mt-1 text-xs font-semibold text-warn">Venta con pérdida: {formatCop(profit)}</p>
  ) : (
    <p role="alert" className="mt-1 text-xs font-semibold text-danger">
      El precio de venta no puede ser menor a lo que costó la compra.
    </p>
  );
}

/** What the salesperson would earn at the price being typed: green with profit, red when it would be a loss. */
/** Solo para el administrador, en pequeño: de dónde sale el costo y cuánto se gana a este precio (bruto → descuento → neto → IVA → utilidad). */
function CostLine({ cost, check }: { cost: CostBreakdown; check: PriceCheck }) {
  return (
    <p className="mt-1 text-xs text-muted">
      Bruto {formatCop(cost.gross)} · Descuento {formatPct(cost.discountPct)} (−{formatCop(cost.discountAmount)}) · Neto {formatCop(cost.net)} · Con IVA{' '}
      {formatCop(cost.withIva)} · Utilidad{' '}
      <strong className={check.profitAmount < 0 ? 'text-warn' : 'text-ok'}>
        {formatCop(check.profitAmount)}
        {check.profitPct !== null && ' (' + formatPct(check.profitPct) + ')'}
      </strong>
    </p>
  );
}

/** What the salesperson would earn at the price being typed: green with profit, red when it would be a loss. */
function PriceHint({ line, check }: { line: DraftLine; check: PriceCheck | undefined }) {
  if (line.type !== 'PRODUCT' || line.listPrice === undefined) return null;
  // El administrador ve siempre el desglose del costo (aunque no cambie el precio); el vendedor, solo la utilidad al editar el precio.
  const cost = check?.costBreakdown;
  if (line.unitPrice === line.listPrice) return cost && check ? <CostLine cost={cost} check={check} /> : null;
  return (
    <>
      <PriceHintBody line={line} check={check} />
      {cost && check && <CostLine cost={cost} check={check} />}
    </>
  );
}

function PriceHintBody({ line, check }: { line: DraftLine; check: PriceCheck | undefined }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span className="text-muted">Precio de lista: {formatCop(line.listPrice ?? 0)}</span>
      {check &&
        (check.profitAmount >= 0 ? (
          <span className="font-semibold text-ok">
            Utilidad: {formatCop(check.profitAmount)}
            {check.profitPct !== null && ` (${formatPct(check.profitPct)})`}
          </span>
        ) : check.allowed ? (
          <span className="font-semibold text-warn">Venta con pérdida: {formatCop(check.profitAmount)}</span>
        ) : (
          <span role="alert" className="font-semibold text-danger">
            Por debajo del costo: no se puede vender a este precio ({formatCop(check.profitAmount)})
          </span>
        ))}
    </div>
  );
}

function LineRow({
  line,
  check,
  error,
  accounts,
  onChange,
  onRemove,
}: {
  line: DraftLine;
  check: PriceCheck | undefined;
  error?: string;
  accounts: Props['accounts'];
  onChange: Props['onChange'];
  onRemove: () => void;
}) {
  const isProduct = line.type === 'PRODUCT';
  const isLabor = line.type === 'LABOR';
  const isOutside = line.type === 'OUTSIDE_PART';
  const share = isLabor ? splitLabor(line.unitPrice) : null;

  return (
    <li className="rounded-xl border border-line p-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-start">
        <div className="min-w-0">
          <span className="badge bg-accent-soft text-accent">{SALE_LINE_LABELS[line.type]}</span>
          {isProduct ? (
            <p className="mt-1 font-semibold">{line.label}</p>
          ) : (
            <input
              className="input mt-1"
              value={line.description}
              maxLength={200}
              placeholder={
                isLabor
                  ? 'Describe el trabajo (ej. CAMBIO DE AMORTIGUADORES)'
                  : isOutside
                    ? 'Describe el repuesto (ej. BRAZO AXIAL SPARK)'
                    : 'Describe el repuesto (ej. AMORTIGUADOR USADO SPARK)'
              }
              aria-label={
                isLabor ? 'Descripción del trabajo' : isOutside ? 'Descripción del repuesto comprado por fuera' : 'Descripción del repuesto de segunda'
              }
              onChange={(e) => onChange(line.key, { description: toUpper(e.target.value) })}
              data-autofocus={line.description === '' ? true : undefined}
            />
          )}
          {isProduct && <p className="text-xs text-muted">{[line.detail, line.stock !== undefined && `Stock: ${line.stock}`].filter(Boolean).join(' · ')}</p>}
        </div>

        {!isLabor && (
          <div>
            <label className="text-xs text-muted" htmlFor={`qty-${line.key}`}>
              Cantidad
            </label>
            <QuantityInput
              id={`qty-${line.key}`}
              value={line.quantity}
              max={isProduct ? (line.stock ?? 1) : 10_000}
              onChange={(quantity) => onChange(line.key, { quantity })}
            />
          </div>
        )}

        <div>
          <label className="text-xs text-muted" htmlFor={`price-${line.key}`}>
            {isLabor ? 'Valor del trabajo' : isOutside ? 'Precio de venta (cada uno)' : 'Precio unitario'}
          </label>
          <MoneyInput
            id={`price-${line.key}`}
            className="sm:w-40"
            value={line.unitPrice > 0 ? String(line.unitPrice) : ''}
            onChange={(digits) => onChange(line.key, { unitPrice: digits === '' ? 0 : Number(digits) })}
            data-autofocus={isLabor && line.unitPrice === 0 ? true : undefined}
          />
        </div>

        <div className="flex items-end justify-between gap-3 sm:flex-col sm:items-end">
          <p className="tabular text-base font-semibold">{formatCop(lineTotalOf(line))}</p>
          <button type="button" className="btn btn-ghost !min-h-8 !px-2 text-danger" onClick={onRemove} aria-label="Quitar esta línea">
            <CloseIcon size={16} />
          </button>
        </div>
      </div>

      {isOutside && (
        <div className="mt-3 grid gap-3 sm:grid-cols-[auto_1fr] sm:items-end">
          <div>
            <label className="text-xs text-muted" htmlFor={`cost-${line.key}`}>
              Lo que costó la compra (cada uno)
            </label>
            <MoneyInput
              id={`cost-${line.key}`}
              className="sm:w-48"
              value={(line.unitCost ?? 0) > 0 ? String(line.unitCost) : ''}
              onChange={(digits) => onChange(line.key, { unitCost: digits === '' ? 0 : Number(digits) })}
            />
          </div>
          <div>
            <label className="text-xs text-muted" htmlFor={`account-${line.key}`}>
              La plata de la compra salió de
            </label>
            <select
              id={`account-${line.key}`}
              className="input"
              value={line.purchaseAccountId ?? ''}
              onChange={(e) => onChange(line.key, { purchaseAccountId: e.target.value })}
            >
              <option value="">Elige la cuenta</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      <PriceHint line={line} check={check} />
      {isOutside && <OutsideHint line={line} />}
      {share && line.unitPrice > 0 && (
        <p className="mt-1 text-xs text-muted">
          Mecánico: <strong className="text-text">{formatCop(share.mechanic)}</strong> · Taller: <strong className="text-text">{formatCop(share.shop)}</strong>
        </p>
      )}
      {error && <p className="mt-1 text-xs font-medium text-danger">{error}</p>}
    </li>
  );
}

export function SaleLines({ lines, checks, errors, accounts, onChange, onRemove }: Props) {
  if (lines.length === 0) {
    return (
      <p className="rounded-xl bg-surface-2 px-4 py-6 text-center text-sm text-muted">
        Aún no hay nada en la venta. Busca los repuestos arriba, o agrega un trabajo, un repuesto de segunda o uno comprado por fuera con los botones de abajo.
      </p>
    );
  }
  return (
    <ul className="space-y-3" aria-label="Líneas de la venta">
      {lines.map((line, index) => (
        <LineRow
          key={line.key}
          line={line}
          check={checks.get(line.key)}
          error={errors[`line-${index}`]}
          accounts={accounts}
          onChange={onChange}
          onRemove={() => onRemove(line.key)}
        />
      ))}
    </ul>
  );
}
