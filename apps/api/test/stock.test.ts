import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createProduct, getProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface MovementPage {
  items: Array<{ type: string; quantity: number; signedDelta: number; stockBefore: number; stockAfter: number; reason: string }>;
  total: number;
}

describe('stock y kardex', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp();
  });
  after(async () => {
    await app.close();
  });

  it('el stock inicial queda registrado como movimiento INITIAL', async () => {
    const product = await createProduct(app, { initialStock: 5 });
    assert.equal(product.stockOnHand, 5);
    const kardex = await app.request<MovementPage>('GET', `/products/${product.id}/movements`);
    assert.equal(kardex.body.total, 1);
    assert.deepEqual(
      { type: kardex.body.items[0]?.type, stockBefore: kardex.body.items[0]?.stockBefore, stockAfter: kardex.body.items[0]?.stockAfter },
      { type: 'INITIAL', stockBefore: 0, stockAfter: 5 },
    );
  });

  it('entradas y salidas cambian el stock y dejan el antes y el después en el kardex', async () => {
    const product = await createProduct(app, { initialStock: 2 });
    assert.equal((await move(app, product.id, 'IN', 3)).status, 201);
    assert.equal((await move(app, product.id, 'OUT', 4)).status, 201);
    assert.equal((await getProduct(app, product.id)).stockOnHand, 1);

    const kardex = await app.request<MovementPage>('GET', `/products/${product.id}/movements?pageSize=10`);
    const out = kardex.body.items.find((m) => m.type === 'OUT');
    assert.deepEqual(
      { signedDelta: out?.signedDelta, stockBefore: out?.stockBefore, stockAfter: out?.stockAfter },
      { signedDelta: -4, stockBefore: 5, stockAfter: 1 },
    );
  });

  it('una salida mayor al stock se rechaza y no cambia nada', async () => {
    const product = await createProduct(app, { initialStock: 3 });
    const res = await move(app, product.id, 'OUT', 4);
    assert.equal(res.status, 422);
    assert.match(JSON.stringify(res.body), /stock/i);
    assert.equal((await getProduct(app, product.id)).stockOnHand, 3);
    const kardex = await app.request<MovementPage>('GET', `/products/${product.id}/movements`);
    assert.equal(kardex.body.total, 1); // solo el inicial
  });

  it('un ajuste negativo tampoco puede dejar el stock por debajo de cero', async () => {
    const product = await createProduct(app, { initialStock: 1 });
    assert.equal((await move(app, product.id, 'ADJUST_OUT', 2)).status, 422);
    assert.equal((await move(app, product.id, 'ADJUST_OUT', 1)).status, 201);
    assert.equal((await getProduct(app, product.id)).stockOnHand, 0);
  });

  it('valida la cantidad y el motivo', async () => {
    const product = await createProduct(app);
    assert.equal((await move(app, product.id, 'IN', 0)).status, 400);
    assert.equal((await move(app, product.id, 'IN', 1.5)).status, 400);
    assert.equal((await app.request('POST', '/stock-movements', { productId: product.id, type: 'IN', quantity: 1, reason: '' })).status, 400);
    assert.equal((await app.request('POST', '/stock-movements', { productId: product.id, type: 'INITIAL', quantity: 1, reason: 'x' })).status, 400);
  });

  it('la base de datos también impide el stock negativo (aunque alguien se salte el servicio)', async () => {
    const product = await createProduct(app, { initialStock: 1 });
    await assert.rejects(() => app.prisma.product.update({ where: { id: product.id }, data: { stockOnHand: -1 } }));
    assert.equal((await getProduct(app, product.id)).stockOnHand, 1);
  });

  it('el kardex no se puede modificar ni borrar (solo se agrega)', async () => {
    const product = await createProduct(app, { initialStock: 1 });
    const movement = await app.prisma.stockMovement.findFirstOrThrow({ where: { productId: product.id } });
    await assert.rejects(() => app.prisma.stockMovement.update({ where: { id: movement.id }, data: { quantity: 99 } }));
    await assert.rejects(() => app.prisma.stockMovement.delete({ where: { id: movement.id } }));
  });

  it('las salidas simultáneas no pueden dejar el stock negativo', async () => {
    const product = await createProduct(app, { initialStock: 3 });
    const results = await Promise.all(Array.from({ length: 6 }, () => move(app, product.id, 'OUT', 1)));
    const done = results.filter((r) => r.status === 201).length;
    const stock = (await getProduct(app, product.id)).stockOnHand;
    assert.ok(stock >= 0, `stock negativo: ${stock}`);
    assert.equal(stock, 3 - done);
  });

  it('el historial global filtra por tipo', async () => {
    const res = await app.request<MovementPage>('GET', '/stock-movements?type=INITIAL&pageSize=100');
    assert.equal(res.status, 200);
    assert.ok(res.body.items.length > 0);
    assert.ok(res.body.items.every((m) => m.type === 'INITIAL'));
  });
});
