import { useProductPriceHistory } from '../../../lib/queries';
import { PriceChange, sourceLabel, whenLabel } from './PriceChange';

/** Every price change of this product, newest first. */
export function ProductPriceHistory({ productId }: { productId: string }) {
  const { data, isLoading, isError } = useProductPriceHistory(productId);
  if (isLoading) return <div className="skeleton h-40 w-full" />;
  if (isError || !data) return <p className="text-sm text-danger">No se pudo cargar el historial de precios.</p>;
  if (data.items.length === 0) return <p className="text-sm text-muted">Este producto aún no tiene cambios de precio.</p>;

  return (
    <ol className="mx-auto max-w-2xl space-y-2">
      {data.items.map((entry) => (
        <li key={entry.id} className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
          <div>
            <p className="text-sm font-semibold">{sourceLabel(entry)}</p>
            <p className="text-xs text-muted">
              {whenLabel(entry)} · {entry.user}
            </p>
          </div>
          <PriceChange entry={entry} />
        </li>
      ))}
    </ol>
  );
}
