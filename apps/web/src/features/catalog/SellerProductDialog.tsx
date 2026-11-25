import type { ReactNode } from 'react';
import { formatCop } from '@maxi/shared';
import { Dialog } from '../../components/Dialog';
import { dash, formatInt } from '../../lib/format';
import { StockBadge } from '../inventory/StockBadge';
import { useSellerProduct } from './sellerQueries';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

/** Read-only product card for the salesperson: price, stock, placement and the supplier's name. Nothing about costs or profit. */
export function SellerProductDialog({ productId, onClose }: { productId: string; onClose: () => void }) {
  const { data: p, isLoading, isError, error } = useSellerProduct(productId);

  return (
    <Dialog title={p ? `${p.brand.name} · ${p.manufacturerRef}` : 'Detalle del producto'} size="md" onClose={onClose}>
      {isLoading && <div className="skeleton h-56 w-full" />}
      {isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error.message}
        </p>
      )}
      {p && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-accent-soft px-4 py-3">
              <p className="text-sm text-muted">Precio de venta</p>
              <p className="tabular text-3xl font-semibold leading-tight">{formatCop(p.salePrice)}</p>
            </div>
            <div className="rounded-xl bg-surface-2 px-4 py-3">
              <p className="text-sm text-muted">Stock</p>
              <p className="tabular text-3xl font-semibold leading-tight">{formatInt(p.stockOnHand)}</p>
              <div className="mt-1">
                <StockBadge status={p.stockStatus} shortfall={0} onOrder={p.onOrder} />
              </div>
            </div>
          </div>
          <dl className="grid gap-4 sm:grid-cols-2">
            <Fact label="SKU">
              <span className="font-mono">{p.sku}</span>
            </Fact>
            <Fact label="Código de barras">{dash(p.barcode)}</Fact>
            <Fact label="Categoría">{p.category.name}</Fact>
            <Fact label="Marca">{p.brand.name}</Fact>
            <Fact label="Referencia">{p.manufacturerRef}</Fact>
            <Fact label="Proveedor">{p.supplier ? p.supplier.name : 'Sin proveedor'}</Fact>
            <Fact label="Posición">{dash(p.position?.name)}</Fact>
            <Fact label="Lado">{dash(p.side?.name)}</Fact>
            <Fact label="Ubicaciones">{dash(p.locations.map((l) => l.code).join(', '))}</Fact>
          </dl>
          <div>
            <p className="text-xs text-muted">Aplicación (vehículos)</p>
            <p className="text-sm font-medium">{dash(p.applicationText)}</p>
          </div>
        </div>
      )}
    </Dialog>
  );
}
