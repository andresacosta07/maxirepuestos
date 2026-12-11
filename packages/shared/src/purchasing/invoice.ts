/**
 * La cuenta de una factura de proveedor al recibir mercancía (2026-12-11, con la factura de ABIN como modelo):
 *   VALOR BRUTO = Σ cantidad × precio bruto
 *   DESCUENTO   = Σ bruto de cada línea × descuento de su proveedor
 *   SUBTOTAL    = bruto − descuento
 *   FLETE       = el que trae la factura (sin IVA; puede ser 0)
 *   IVA         = (subtotal + flete) × IVA general  ← el flete también paga IVA
 *   TOTAL       = subtotal + flete + IVA
 * Sin redondeos intermedios (como la factura): solo se redondean el descuento y el IVA, al peso.
 */

export interface InvoiceLine {
  quantity: number;
  /** Precio bruto por unidad (el «valor unitario» de la factura). */
  costGross: number;
  /** Descuento del proveedor del producto (fracción: 0.2 = 20 %). */
  discountPct: number;
}

export interface InvoiceTotals {
  gross: number;
  discount: number;
  subtotal: number;
  freight: number;
  iva: number;
  total: number;
}

export function invoiceTotals(lines: readonly InvoiceLine[], freight: number, ivaPct: number): InvoiceTotals {
  const gross = lines.reduce((sum, l) => sum + l.quantity * l.costGross, 0);
  const discount = Math.round(lines.reduce((sum, l) => sum + l.quantity * l.costGross * l.discountPct, 0));
  const subtotal = gross - discount;
  const iva = Math.round((subtotal + freight) * ivaPct);
  return { gross, discount, subtotal, freight, iva, total: subtotal + freight + iva };
}

/** El IVA de un flete (lo que se suma a la factura y al gasto del día). */
export const freightIva = (freight: number, ivaPct: number): number => Math.round(freight * ivaPct);

/** Lo que cuesta una unidad paso a paso, para mostrarlo al recibir (sin redondeos intermedios; se redondea solo lo que se muestra). */
export function unitCostSteps(costGross: number, discountPct: number, ivaPct: number) {
  const net = costGross * (1 - discountPct);
  return {
    discount: Math.round(costGross * discountPct),
    net: Math.round(net),
    iva: Math.round(net * ivaPct),
    withIva: Math.round(net * (1 + ivaPct)),
  };
}
