import { productDetail, productName } from '@maxi/shared';

/** Un producto como lo manda la API, con su categoría, marca, posición y lado como listas ({ name }). */
interface NamedProduct {
  category: { name: string };
  brand: { name: string };
  manufacturerRef: string;
  applicationText: string;
  position?: { name: string } | null;
  side?: { name: string } | null;
}

/** El nombre en grande (categoría · aplicación) y el detalle en pequeño (marca referencia · posición lado). Ver shared/product-name. */
export function productNames(p: NamedProduct): { name: string; detail: string } {
  return {
    name: productName({ category: p.category.name, application: p.applicationText }),
    detail: productDetail({ brand: p.brand.name, ref: p.manufacturerRef, position: p.position?.name, side: p.side?.name }),
  };
}
