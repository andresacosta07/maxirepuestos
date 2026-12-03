import { describe, expect, it } from 'vitest';
import {
  EMPTY_DRAFT,
  addManual,
  addPayment,
  addProduct,
  draftErrors,
  draftTotals,
  inSale,
  outsideBelowCost,
  sellableFirst,
  payAllWith,
  realProfit,
  removeLine,
  toSaleInput,
  updateLine,
  type Draft,
} from './saleDraft';

const spark = { id: 'p1', label: 'MONROE G7312', salePrice: 173_000, stockOnHand: 3 };
const customer = { customerName: 'Ana', customerPhone: '300 123 4567', vehiclePlate: 'ABC123', vehicleModel: 'Spark 2015', notes: '' };

describe('agregar repuestos', () => {
  it('agrega el repuesto con su precio de lista y suma una unidad si ya estaba', () => {
    let lines = addProduct([], spark);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ type: 'PRODUCT', quantity: 1, unitPrice: 173_000, listPrice: 173_000 });
    lines = addProduct(lines, spark);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.quantity).toBe(2);
  });

  it('nunca pasa del stock y un repuesto agotado no se agrega', () => {
    let lines = addProduct([], { ...spark, stockOnHand: 1 });
    lines = addProduct(lines, { ...spark, stockOnHand: 1 });
    expect(lines[0]?.quantity).toBe(1);
    expect(addProduct([], { ...spark, stockOnHand: 0 })).toEqual([]);
  });

  it('cambiar el precio no toca el precio de lista, y se puede quitar la línea', () => {
    const [line] = addProduct([], spark);
    const edited = updateLine([line!], line!.key, { unitPrice: 150_000 });
    expect(edited[0]).toMatchObject({ unitPrice: 150_000, listPrice: 173_000 });
    expect(removeLine(edited, line!.key)).toEqual([]);
  });

  it('el buscador de la venta sabe cuántas van y si cabe otra (sin pasar del stock)', () => {
    const product = { id: spark.id, stockOnHand: 3 };
    expect(inSale([], product)).toEqual({ quantity: 0, canAddMore: true });
    let lines = addProduct([], spark);
    lines = addProduct(lines, spark);
    expect(inSale(lines, product)).toEqual({ quantity: 2, canAddMore: true });
    lines = addProduct(lines, spark);
    expect(inSale(lines, product)).toEqual({ quantity: 3, canAddMore: false });
    expect(inSale([], { id: 'agotado', stockOnHand: 0 })).toEqual({ quantity: 0, canAddMore: false });
  });

  it('en el buscador salen primero los que se pueden vender; los agotados al final (sin perder el orden)', () => {
    const items = [
      { id: 'a', inStock: false },
      { id: 'b', inStock: true },
      { id: 'c', inStock: false },
      { id: 'd', inStock: true },
    ];
    expect(sellableFirst(items).map((i) => i.id)).toEqual(['b', 'd', 'a', 'c']);
  });
});

describe('totales', () => {
  it('suma repuestos y mano de obra, y calcula el saldo con los pagos', () => {
    let lines = addProduct([], spark);
    lines = addManual(lines, 'LABOR');
    lines = updateLine(lines, lines[1]!.key, { description: 'montaje', unitPrice: 100_000 });
    const draft: Draft = { ...EMPTY_DRAFT, lines, payments: addPayment([], 'cash', 100_000), customer };
    expect(draftTotals(draft)).toMatchObject({ total: 273_000, laborTotal: 100_000, mechanicTotal: 50_000, paid: 100_000, balance: 173_000 });
  });

  it('pagar con la misma cuenta dos veces suma el valor', () => {
    expect(addPayment(addPayment([], 'cash', 10_000), 'cash', 5_000)).toMatchObject([{ accountId: 'cash', amount: 15_000 }]);
    expect(addPayment([], 'cash', 0)).toEqual([]);
  });
});

describe('validación igual a la de la API', () => {
  const base = (): Draft => ({ ...EMPTY_DRAFT, lines: addProduct([], spark) });

  it('una venta vacía pide agregar algo', () => {
    expect(draftErrors(EMPTY_DRAFT).lines).toBeDefined();
  });

  it('solo repuestos pagados completos no necesita datos del cliente', () => {
    expect(draftErrors({ ...base(), payments: addPayment([], 'cash', 173_000) })).toEqual({});
  });

  it('con saldo pendiente pide nombre y teléfono', () => {
    const errors = draftErrors({ ...base(), payments: addPayment([], 'cash', 73_000) });
    expect(Object.keys(errors)).toEqual(expect.arrayContaining(['customerName', 'customerPhone']));
  });

  it('con mano de obra pide además placa y modelo', () => {
    const lines = updateLine(addManual([], 'LABOR'), 'k0', {});
    const labor = addManual([], 'LABOR');
    const draft: Draft = {
      ...EMPTY_DRAFT,
      lines: updateLine(labor, labor[0]!.key, { description: 'alineación', unitPrice: 80_000 }),
      payments: addPayment([], 'cash', 80_000),
    };
    expect(lines).toHaveLength(1);
    expect(Object.keys(draftErrors(draft))).toEqual(expect.arrayContaining(['customerName', 'customerPhone', 'vehiclePlate', 'vehicleModel']));
    expect(draftErrors({ ...draft, customer })).toEqual({});
  });

  it('la mano de obra nace con la descripción «MANO DE OBRA» (se puede cambiar); los demás tipos, vacía', () => {
    expect(addManual([], 'LABOR')[0]?.description).toBe('MANO DE OBRA');
    expect(addManual([], 'USED_PART')[0]?.description).toBe('');
    expect(addManual([], 'OUTSIDE_PART')[0]?.description).toBe('');
  });

  it('«el cliente no dejó datos» deja vender con mano de obra sin nombre, teléfono, placa ni modelo, pero no con saldo por pagar', () => {
    const labor = addManual([], 'LABOR');
    const withLabor: Draft = {
      ...EMPTY_DRAFT,
      lines: updateLine(labor, labor[0]!.key, { unitPrice: 80_000 }),
      payments: addPayment([], 'cash', 80_000),
      noCustomerData: true,
    };
    expect(draftErrors(withLabor)).toEqual({});
    expect(toSaleInput(withLabor).noCustomerData).toBe(true);
    expect(draftErrors({ ...withLabor, payments: addPayment([], 'cash', 30_000) }).noCustomerData).toBeDefined();
  });

  it('los pagos no pueden pasar del total', () => {
    expect(draftErrors({ ...base(), payments: addPayment([], 'cash', 200_000) }).payments).toMatch(/superan/);
  });

  it('un repuesto de segunda o mano de obra sin descripción ni precio se marca', () => {
    const draft: Draft = { ...EMPTY_DRAFT, lines: addManual([], 'USED_PART'), payments: [] };
    expect(Object.keys(draftErrors(draft)).some((k) => k.startsWith('line-'))).toBe(true);
  });
});

describe('Mercado Libre', () => {
  const ml = (): Draft => ({
    ...EMPTY_DRAFT,
    channel: 'MERCADO_LIBRE',
    commission: 28_000,
    lines: addProduct([], { id: 'p1', label: 'MONROE G7312', salePrice: 200_000, stockOnHand: 5 }),
  });

  it('la venta se paga completa con la cuenta elegida y la comisión viaja con la venta', () => {
    const draft = { ...ml(), payments: payAllWith([], 'ml', 200_000) };
    expect(draftTotals(draft)).toMatchObject({ total: 200_000, paid: 200_000, balance: 0 });
    expect(toSaleInput(draft)).toMatchObject({ channel: 'MERCADO_LIBRE', commission: 28_000, payments: [{ accountId: 'ml', amount: 200_000 }] });
    expect(draftErrors(draft)).toEqual({});
  });

  it('si cambia el total, el pago sigue siendo el total (no queda un valor viejo)', () => {
    const draft = { ...ml(), payments: payAllWith([], 'ml', 200_000) };
    const edited = { ...draft, lines: updateLine(draft.lines, draft.lines[0]!.key, { unitPrice: 150_000 }) };
    expect(toSaleInput(edited)).toMatchObject({ payments: [{ accountId: 'ml', amount: 150_000 }] });
    expect(draftTotals(edited).balance).toBe(0);
  });

  it('sin cuenta elegida falta el pago; en la tienda la comisión no viaja', () => {
    expect(draftErrors(ml()).payments).toBeDefined();
    const shop = { ...EMPTY_DRAFT, commission: 5_000, lines: ml().lines, payments: addPayment([], 'cash', 200_000) };
    expect(toSaleInput(shop)).toMatchObject({ channel: 'SHOP', commission: 0 });
  });

  it('la utilidad real descuenta la comisión de lo que ganaron los repuestos', () => {
    const draft = ml();
    const key = draft.lines[0]!.key;
    expect(realProfit(draft, new Map([[key, 81_000]]))).toBe(81_000 - 28_000);
    expect(realProfit(draft, new Map([[key, undefined]]))).toBeNull(); // todavía calculando
    const withLabor = { ...draft, lines: updateLine(addManual(draft.lines, 'LABOR'), addManual(draft.lines, 'LABOR')[1]!.key, {}) };
    expect(realProfit({ ...withLabor, commission: 0 }, new Map([[key, 81_000]]))).toBe(81_000);
  });
});

describe('repuestos comprados por fuera', () => {
  /** El caso del dueño: brazo axial 30.000→35.000 y empaques 94.000→94.000, comprados con el efectivo. */
  const outsideDraft = (payAccount: string): Draft => {
    let lines = addManual([], 'OUTSIDE_PART', 'cash');
    lines = addManual(lines, 'OUTSIDE_PART', 'cash');
    lines = updateLine(lines, lines[0]!.key, { description: 'BRAZO AXIAL', unitCost: 30_000, unitPrice: 35_000 });
    lines = updateLine(lines, lines[1]!.key, { description: 'EMPAQUES', unitCost: 94_000, unitPrice: 94_000 });
    return { ...EMPTY_DRAFT, lines, payments: addPayment([], payAccount, 129_000), customer };
  };

  it('la línea nueva arranca con la cuenta del efectivo y sin costo; la venta cuenta lo que se vende', () => {
    const [line] = addManual([], 'OUTSIDE_PART', 'cash');
    expect(line).toMatchObject({ type: 'OUTSIDE_PART', unitCost: 0, purchaseAccountId: 'cash', quantity: 1, unitPrice: 0 });
    expect(draftTotals(outsideDraft('juan')).total).toBe(129_000);
  });

  it('manda a la API el costo y la cuenta de la compra, y es válida cuando todo está escrito', () => {
    const draft = outsideDraft('juan');
    expect(toSaleInput(draft)).toMatchObject({
      lines: [
        { type: 'OUTSIDE_PART', description: 'BRAZO AXIAL', quantity: 1, unitCost: 30_000, unitPrice: 35_000, purchaseAccountId: 'cash' },
        { type: 'OUTSIDE_PART', description: 'EMPAQUES', unitCost: 94_000, unitPrice: 94_000, purchaseAccountId: 'cash' },
      ],
    });
    expect(draftErrors(draft)).toEqual({});
  });

  it('falta el costo, el precio o la cuenta de la compra: lo dice por línea', () => {
    const draft = outsideDraft('juan');
    const noCost = { ...draft, lines: updateLine(draft.lines, draft.lines[0]!.key, { unitCost: 0 }) };
    expect(draftErrors(noCost)['line-0']).toBe('Escribe lo que costó la compra');
    const noAccount = { ...draft, lines: updateLine(draft.lines, draft.lines[0]!.key, { purchaseAccountId: '' }) };
    expect(draftErrors(noAccount)['line-0']).toBe('Elige de qué cuenta salió la plata de la compra');
  });

  it('pagar en otra cuenta no inventa traslados: la venta no manda nada de «reponer» y la API acepta el cuerpo', () => {
    const body = toSaleInput(outsideDraft('juan'));
    expect(body).not.toHaveProperty('restock');
    expect(draftErrors(outsideDraft('juan'))).toEqual({});
  });

  it('un vendedor no puede dejar el precio por debajo de la compra; sin ganancia (igual) sí', () => {
    const draft = outsideDraft('juan');
    expect(outsideBelowCost(draft.lines)).toBe(false);
    expect(outsideBelowCost(updateLine(draft.lines, draft.lines[0]!.key, { unitPrice: 29_000 }))).toBe(true);
    expect(outsideBelowCost(updateLine(draft.lines, draft.lines[0]!.key, { unitPrice: 30_000 }))).toBe(false);
  });

  it('la utilidad estimada suma venta − compra de los repuestos por fuera', () => {
    expect(realProfit({ ...outsideDraft('juan'), channel: 'MERCADO_LIBRE', commission: 1_000, payments: payAllWith([], 'ml', 129_000) }, new Map())).toBe(
      4_000,
    );
  });
});
