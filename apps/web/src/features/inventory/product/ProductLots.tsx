import { LOT_SOURCE_LABELS, formatCop } from '@maxi/shared';
import { formatDateTime, formatInt } from '../../../lib/format';
import { useProductLots } from '../../../lib/queries';

/**
 * Los lotes del producto (decisión del usuario 2026-12-11): cada llegada con su costo. Se vende primero el más antiguo y el precio
 * de venta lo fija el más caro que aún tiene unidades. Solo el administrador ve esta pestaña (lleva costos).
 */
export function ProductLots({ productId }: { productId: string }) {
  const { data, isLoading, isError } = useProductLots(productId);
  if (isLoading) return <div className="skeleton h-24 w-full" />;
  if (isError || !data) return <p className="text-sm text-danger">No se pudieron cargar los lotes.</p>;
  if (data.items.length === 0) return <p className="text-sm text-muted">Aún no hay lotes: aparecen cuando entra mercancía.</p>;

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted">Se vende primero el lote más antiguo. El precio de venta lo fija el lote más caro que aún tiene unidades.</p>
      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead className="bg-surface-2/60 text-xs uppercase tracking-wide text-muted">
            <tr>
              <th scope="col" className="px-3 py-2">
                Llegó
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Bruto
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Con IVA
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Quedan
              </th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((lot) => (
              <tr key={lot.id} className={`border-t border-line ${lot.quantityLeft === 0 ? 'text-muted' : ''}`}>
                <td className="px-3 py-2">
                  <span className="block">{formatDateTime(lot.createdAt)}</span>
                  <span className="block text-xs text-muted">{LOT_SOURCE_LABELS[lot.source]}</span>
                  {lot.sellsNext && <span className="badge mr-1 mt-1 bg-accent-soft text-accent">Se vende primero</span>}
                  {lot.setsPrice && <span className="badge mt-1 bg-warn-soft text-warn">Fija el precio</span>}
                </td>
                <td className="tabular px-3 py-2 text-right">{lot.costGross === null ? '—' : formatCop(lot.costGross)}</td>
                <td className="tabular px-3 py-2 text-right">{lot.costWithIva === null ? '—' : formatCop(lot.costWithIva)}</td>
                <td className="tabular px-3 py-2 text-right font-semibold">
                  {formatInt(lot.quantityLeft)} <span className="font-normal text-muted">de {formatInt(lot.quantityIn)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
