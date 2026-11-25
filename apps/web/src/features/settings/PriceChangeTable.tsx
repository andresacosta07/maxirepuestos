import { formatCop } from '@maxi/shared';
import type { PriceChangeRow, ProductLabel } from '../../lib/types';

/** "KMX · CV19-5887" — the way a person names a product. */
export const productName = (p: Pick<ProductLabel, 'brand' | 'ref'>): string => `${p.brand} · ${p.ref}`;

/** Which products change price, identified by brand, reference and application (not just the SKU), with the difference. */
export function PriceChangeTable({ rows, total }: { rows: readonly PriceChangeRow[]; total: number }) {
  return (
    <div className="max-h-72 overflow-y-auto rounded-xl border border-line">
      <table className="w-full text-left text-sm">
        <thead className="sticky top-0 bg-surface-2 text-xs uppercase text-muted">
          <tr>
            <th scope="col" className="px-3 py-2">
              Producto
            </th>
            <th scope="col" className="px-3 py-2 text-right">
              Antes
            </th>
            <th scope="col" className="px-3 py-2 text-right">
              Después
            </th>
            <th scope="col" className="px-3 py-2 text-right">
              Diferencia
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const diff = row.afterPrice - row.beforePrice;
            return (
              <tr key={row.sku} className="border-t border-line align-top">
                <td className="px-3 py-2">
                  <span className="font-semibold">{productName(row)}</span>
                  <span className="line-clamp-1 block text-muted">{row.application}</span>
                  <span className="block text-xs text-muted">
                    <span className="font-mono">{row.sku}</span> · {row.category}
                    {row.supplier ? ` · ${row.supplier}` : ' · Sin proveedor'}
                  </span>
                </td>
                <td className="tabular px-3 py-2 text-right text-muted">{formatCop(row.beforePrice)}</td>
                <td className="tabular px-3 py-2 text-right font-semibold">{formatCop(row.afterPrice)}</td>
                <td className={`tabular px-3 py-2 text-right text-xs font-semibold ${diff > 0 ? 'text-warn' : 'text-ok'}`}>
                  {diff > 0 ? '+' : '−'}
                  {formatCop(Math.abs(diff))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {total > rows.length && (
        <p className="border-t border-line px-3 py-2 text-xs text-muted">
          Se muestran los primeros {rows.length} de {total}.
        </p>
      )}
    </div>
  );
}
