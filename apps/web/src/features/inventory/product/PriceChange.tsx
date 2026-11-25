import { PRICE_SOURCE_LABELS, formatCop } from '@maxi/shared';
import { formatDateTime } from '../../../lib/format';
import type { PriceHistoryEntry } from '../../../lib/types';

const priceOf = (values: PriceHistoryEntry['oldValues']): number | null => (typeof values.salePrice === 'number' ? values.salePrice : null);

/** "$ 518.000 → $ 536.000" with an arrow that shows the direction. */
export function PriceChange({ entry }: { entry: PriceHistoryEntry }) {
  const before = priceOf(entry.oldValues);
  const after = priceOf(entry.newValues);
  const up = before !== null && after !== null && after > before;
  const down = before !== null && after !== null && after < before;
  return (
    <span className="tabular whitespace-nowrap text-sm">
      <span className="text-muted">{before === null ? '—' : formatCop(before)}</span>
      <span className={`mx-2 font-semibold ${up ? 'text-danger' : down ? 'text-ok' : 'text-muted'}`} aria-label={up ? 'subió' : down ? 'bajó' : 'igual'}>
        {up ? '↑' : down ? '↓' : '→'}
      </span>
      <span className="font-semibold">{after === null ? '—' : formatCop(after)}</span>
    </span>
  );
}

export const sourceLabel = (entry: PriceHistoryEntry): string => PRICE_SOURCE_LABELS[entry.source];
export const whenLabel = (entry: PriceHistoryEntry): string => formatDateTime(entry.createdAt);
