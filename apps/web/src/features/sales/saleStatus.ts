import type { SaleStatus } from '@maxi/shared';

/** Badge colors of a sale's status (always shown together with its text). */
export const STATUS_STYLE: Record<SaleStatus, string> = {
  PAID: 'bg-ok-soft text-ok',
  OPEN: 'bg-warn-soft text-warn',
  VOID: 'bg-danger-soft text-danger',
};
