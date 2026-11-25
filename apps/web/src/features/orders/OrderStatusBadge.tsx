import { ORDER_STATUS_LABELS, type OrderStatus } from '@maxi/shared';
import { AlertIcon, CheckIcon, CloseIcon, TruckIcon } from '../../components/Icons';

const STYLE: Record<OrderStatus, string> = {
  ORDERED: 'bg-accent-soft text-accent',
  PARTIAL: 'bg-warn-soft text-warn',
  RECEIVED: 'bg-ok-soft text-ok',
  CANCELLED: 'bg-surface-2 text-muted',
};

const ICON: Record<OrderStatus, typeof CheckIcon> = {
  ORDERED: TruckIcon,
  PARTIAL: AlertIcon,
  RECEIVED: CheckIcon,
  CANCELLED: CloseIcon,
};

/** Icon + text, never color alone. */
export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const Icon = ICON[status];
  return (
    <span className={`badge ${STYLE[status]}`}>
      <Icon size={14} /> {ORDER_STATUS_LABELS[status]}
    </span>
  );
}
