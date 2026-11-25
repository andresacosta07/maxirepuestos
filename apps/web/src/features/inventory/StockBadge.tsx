import { STOCK_STATUS_LABELS, type StockStatus } from '@maxi/shared';
import { AlertIcon, ArrowUpIcon, CheckIcon, TruckIcon } from '../../components/Icons';

interface Props {
  status: StockStatus;
  /** Units missing to reach the target stock. */
  shortfall: number;
  /** Units still to arrive from open purchase orders. */
  onOrder: number;
  /** Stack the badges (table cell) instead of putting them in a row. */
  stacked?: boolean;
}

const STYLE: Record<StockStatus, string> = {
  SOLD_OUT: 'bg-danger-soft text-danger',
  LOW: 'bg-warn-soft text-warn',
  SHORT: 'bg-accent-soft text-accent',
  OK: 'bg-ok-soft text-ok',
};

const ICON: Record<StockStatus, typeof CheckIcon> = {
  SOLD_OUT: AlertIcon,
  LOW: AlertIcon,
  SHORT: ArrowUpIcon,
  OK: CheckIcon,
};

/** The stock status is always icon + text (never color alone). "Order placed" is a second badge. */
export function StockBadge({ status, shortfall, onOrder, stacked }: Props) {
  const Icon = ICON[status];
  const label = status === 'SHORT' ? `Faltan ${shortfall}` : STOCK_STATUS_LABELS[status];
  return (
    <span className={`inline-flex gap-1.5 ${stacked ? 'flex-col items-end' : 'flex-wrap items-center'}`}>
      <span className={`badge ${STYLE[status]}`} title={status === 'SHORT' ? 'Faltan unidades para llegar al stock objetivo' : undefined}>
        <Icon size={14} /> {label}
      </span>
      {onOrder > 0 && (
        <span className="badge bg-surface-2 text-text ring-1 ring-line" title={`Llegan ${onOrder} unidades de un pedido ya realizado`}>
          <TruckIcon size={14} /> Pedido realizado · {onOrder}
        </span>
      )}
    </span>
  );
}
