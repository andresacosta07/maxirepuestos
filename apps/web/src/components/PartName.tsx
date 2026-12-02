import { productName } from '@maxi/shared';

interface Props {
  category: string;
  application: string;
  brand: string;
  /** La referencia del fabricante. */
  partRef: string;
  sku?: string;
  /** Tachado (p. ej. un producto que «No llegó» y se quita del pedido). */
  struck?: boolean;
}

/**
 * El nombre de un repuesto en una lista (2026-12-02, decisión del usuario, igual que en Ventas): en grande CATEGORÍA · APLICACIÓN
 * (qué es y para qué carro) y debajo, en pequeño, MARCA REFERENCIA · SKU. La posición y el lado van en sus propias columnas.
 */
export function PartName({ category, application, brand, partRef, sku, struck = false }: Props) {
  const name = productName({ category, application });
  return (
    <span className="block min-w-0">
      <span className={`line-clamp-2 block font-semibold ${struck ? 'line-through' : ''}`} title={name}>
        {name}
      </span>
      <span className="mt-0.5 block text-xs text-muted">
        <span className="font-semibold text-text/80">{brand}</span> {partRef}
        {sku && (
          <>
            {' · '}
            <span className="font-mono">{sku}</span>
          </>
        )}
      </span>
    </span>
  );
}
