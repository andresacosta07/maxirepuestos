import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startTestApp, type TestApp } from './helpers/test-app';

describe('la API arranca con una base de datos limpia', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp();
  });
  after(async () => {
    await app.close();
  });

  it('responde al health check', async () => {
    const res = await app.request<{ environment: string }>('GET', '/health');
    assert.equal(res.status, 200);
    // Sin APP_ENV=qa es producción: la web NO muestra el aviso de ambiente de pruebas.
    assert.equal(res.body.environment, 'production');
  });

  it('las migraciones dejan las posiciones y lados por defecto', async () => {
    const positions = await app.request<Array<{ name: string }>>('GET', '/catalogs/positions');
    assert.ok(positions.body.some((p) => p.name === 'DELANTERA'));
    const sides = await app.request<Array<{ name: string }>>('GET', '/catalogs/sides');
    assert.deepEqual(sides.body.map((s) => s.name).sort(), ['DER', 'IZQ', 'IZQ/DER']);
  });
});
