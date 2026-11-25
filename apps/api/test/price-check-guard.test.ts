import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { PRICE_CHECKS_PER_MINUTE } from '../src/sales/sales.controller';
import { createProduct } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

describe('verificación de precio del vendedor: auditada y con límite por minuto (M-1)', () => {
  let app: TestApp;
  let productId: string;
  let okSoFar = 0;
  before(async () => {
    app = await startTestApp();
    productId = (await createProduct(app, { costGross: 100000 })).id;
  });
  after(async () => {
    await app.close();
  });

  const check = async (client: TestApp['vendedor'], unitPrice: number) => {
    const res = await client.request('POST', '/sales/price-check', { productId, unitPrice });
    if (res.status === 200) okSoFar += 1;
    return res;
  };

  it('cada consulta del vendedor queda en la auditoría, sin el costo ni la utilidad', async () => {
    assert.equal((await check(app.vendedor, 150000)).status, 200);
    const entry = await app.prisma.auditLog.findFirst({ where: { action: 'PRICE_CHECK', entityId: productId } });
    assert.ok(entry, 'falta el registro');
    assert.equal(entry.userId, app.ids.vendedorId);
    assert.deepEqual(JSON.parse(entry.changes ?? '{}'), { unitPrice: 150000 });
  });

  it('las del administrador no se registran (él ya ve el costo)', async () => {
    const before = await app.prisma.auditLog.count({ where: { action: 'PRICE_CHECK' } });
    assert.equal((await check(app, 150000)).status, 200);
    assert.equal(await app.prisma.auditLog.count({ where: { action: 'PRICE_CHECK' } }), before);
  });

  it(`no responde más de ${PRICE_CHECKS_PER_MINUTE} por minuto desde la misma dirección`, async () => {
    const statuses: number[] = [];
    for (let i = 0; i < PRICE_CHECKS_PER_MINUTE + 5; i++) statuses.push((await check(app.vendedor, 150000 + i)).status);
    assert.equal(okSoFar, PRICE_CHECKS_PER_MINUTE, `respuestas: ${statuses.join(',')}`);
    assert.equal(statuses.at(-1), 429);
  });
});
