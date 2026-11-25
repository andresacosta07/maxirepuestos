/** Plain-language explanations shown by the ⓘ icons. */
export const GLOSSARY = {
  costGross: 'Precio bruto: lo que cuesta el producto en la lista de tu proveedor, antes del descuento y del IVA.',
  discount:
    'Descuento: el porcentaje que te rebaja tu proveedor sobre el precio bruto. Cada proveedor tiene el suyo (se define en Configuración). Ej.: 15 % sobre $100.000 → pagas $85.000.',
  costNet: 'Precio neto: lo que pagas después del descuento del proveedor, todavía sin IVA.',
  iva: 'IVA: el impuesto que se suma al precio neto. Es el mismo para todos los productos (por defecto 19 %) y solo se cambia en Configuración.',
  costWithIva: 'Costo con IVA: precio neto + IVA. Es lo que realmente te cuesta tener el producto.',
  margin: 'Utilidad: el porcentaje que ganas encima del costo con IVA. Con 45 %, un costo con IVA de $357.000 da un precio de $517.650 antes de redondear.',
  rounding: 'Redondeo: deja el precio final en un número «redondo». Ej.: al 1.000 más cercano, $517.650 pasa a $518.000. Es general para todos los productos.',
  profit: 'Ganancia por unidad: precio de venta menos lo que te cuesta (costo con IVA).',
  salePrice: 'Precio de venta = precio bruto − descuento del proveedor + IVA + utilidad, redondeado.',
  marginSource: 'De dónde sale la utilidad de este producto: la propia del producto, la de su categoría o la general (en ese orden de prioridad).',
  stockMin:
    'Stock mínimo: si hay MENOS que esta cantidad el producto aparece como «Stock bajo» y se sugiere pedirlo (tener justo esta cantidad no es stock bajo).',
  targetStock: 'Stock objetivo: las unidades que quieres tener. Al armar un pedido se sugiere lo que falta para llegar a este número.',
  globalToggle:
    'Encendido: la utilidad de este producto es la de su categoría (o la general) y cambia cuando esa configuración cambia. Apagado: el producto tiene su propia utilidad y ninguna configuración la modifica. El descuento y el IVA nunca se editan por producto.',
  generalMargin: 'Utilidad general: la que usa cualquier producto cuya categoría no tenga una utilidad propia y que no tenga una propia.',
  categoryMargin: 'Utilidad por categoría: reemplaza a la utilidad general para los productos de esa categoría (salvo los que tengan una utilidad propia).',
  supplierDiscount: 'Descuento del proveedor: se aplica al precio bruto de todos los productos de ese proveedor. Sin proveedor o sin descuento = 0 %.',
} as const;

export type GlossaryKey = keyof typeof GLOSSARY;
