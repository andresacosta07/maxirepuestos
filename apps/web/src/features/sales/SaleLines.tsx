import { SALE_LINE_LABELS, formatCop, splitLabor, toUpper } from '@maxi/shared';
import { CloseIcon } from '../../components/Icons';
import { MoneyInput } from '../../components/MoneyInput';
import { formatPct } from '../../lib/format';
import { lineTotalOf } from './saleDraft';
import type { DraftLine } from './saleDraft';
import type { PriceCheck } from './salesQueries';

interface Props {
  lines: DraftLine[];
  checks: Map<string, PriceCheck | undefined>;
  errors: Record<string, string>;
  onChange: (key: string, patch: Partial<Pick<DraftLine, 'description' | 'quantity' | 'unitPrice'>>) => void;
  onRemove: (key: string) => void;
}

/** What the salesperson would earn at the price being typed: green with profit, red when it would be a loss. */
function PriceHint({ line, check }: { line: DraftLine; check: PriceCheck | undefined }) {
  if (line.type !== 'PRODUCT' || line.listPrice === undefined || line.unitPrice === line.listPrice) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span className="text-muted">Precio de lista: {formatCop(line.listPrice)}</span>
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
  onChange,
  onRemove,
}: {
  line: DraftLine;
  check: PriceCheck | undefined;
  error?: string;
  onChange: Props['onChange'];
  onRemove: () => void;
}) {
  const isProduct = line.type === 'PRODUCT';
  const isLabor = line.type === 'LABOR';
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
              placeholder={isLabor ? 'Describe el trabajo (ej. CAMBIO DE AMORTIGUADORES)' : 'Describe el repuesto (ej. AMORTIGUADOR USADO SPARK)'}
              aria-label={isLabor ? 'Descripción del trabajo' : 'Descripción del repuesto de segunda'}
              onChange={(e) => onChange(line.key, { description: toUpper(e.target.value) })}
              data-autofocus={line.description === '' ? true : undefined}
            />
          )}
          {isProduct && line.stock !== undefined && <p className="text-xs text-muted">Stock: {line.stock}</p>}
        </div>

        {!isLabor && (
          <div>
            <label className="text-xs text-muted" htmlFor={`qty-${line.key}`}>
              Cantidad
            </label>
            <input
              id={`qty-${line.key}`}
              className="input tabular w-24"
              type="number"
              inputMode="numeric"
              min={1}
              max={isProduct ? line.stock : 10_000}
              value={line.quantity}
              onChange={(e) => onChange(line.key, { quantity: Math.max(1, Math.min(Number(e.target.value) || 1, isProduct ? (line.stock ?? 1) : 10_000)) })}
            />
          </div>
        )}

        <div>
          <label className="text-xs text-muted" htmlFor={`price-${line.key}`}>
            {isLabor ? 'Valor del trabajo' : 'Precio unitario'}
          </label>
          <MoneyInput
            id={`price-${line.key}`}
            className="sm:w-40"
            value={line.unitPrice > 0 ? String(line.unitPrice) : ''}
            onChange={(digits) => onChange(line.key, { unitPrice: digits === '' ? 0 : Number(digits) })}
          />
        </div>

        <div className="flex items-end justify-between gap-3 sm:flex-col sm:items-end">
          <p className="tabular text-base font-semibold">{formatCop(lineTotalOf(line))}</p>
          <button type="button" className="btn btn-ghost !min-h-8 !px-2 text-danger" onClick={onRemove} aria-label="Quitar esta línea">
            <CloseIcon size={16} />
          </button>
        </div>
      </div>

      <PriceHint line={line} check={check} />
      {share && line.unitPrice > 0 && (
        <p className="mt-1 text-xs text-muted">
          Mecánico: <strong className="text-text">{formatCop(share.mechanic)}</strong> · Taller: <strong className="text-text">{formatCop(share.shop)}</strong>
        </p>
      )}
      {error && <p className="mt-1 text-xs font-medium text-danger">{error}</p>}
    </li>
  );
}

export function SaleLines({ lines, checks, errors, onChange, onRemove }: Props) {
  if (lines.length === 0) {
    return (
      <p className="rounded-xl bg-surface-2 px-4 py-6 text-center text-sm text-muted">
        Aún no hay nada en la venta. Busca los repuestos arriba, o agrega un trabajo o un repuesto de segunda con los botones de abajo.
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
          onChange={onChange}
          onRemove={() => onRemove(line.key)}
        />
      ))}
    </ul>
  );
}
