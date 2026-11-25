import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { LoggerService } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describeError } from '../src/common/unexpected-error.filter';
import { SalesService } from '../src/sales/sales.service';
import { startTestApp, type TestApp } from './helpers/test-app';

const CUSTOMER_PHONE = '3001234567';

describe('registro de errores inesperados (logs/app-AAAA-MM-DD.log)', () => {
  it('de un error de base de datos solo guarda su código, nunca los datos de la consulta (teléfonos, placas…)', () => {
    const known = new Prisma.PrismaClientKnownRequestError(`Fallo con customerPhone: "${CUSTOMER_PHONE}"`, {
      code: 'P2025',
      clientVersion: 'test',
      meta: { modelName: 'Sale' },
    });
    const validation = new Prisma.PrismaClientValidationError(`Invalid prisma.sale.create() { customerPhone: "${CUSTOMER_PHONE}", plate: "ABC123" }`, {
      clientVersion: 'test',
    });
    assert.deepEqual(describeError(known), { line: 'Error de base de datos P2025 en Sale' });
    for (const error of [known, validation]) {
      const { line, stack } = describeError(error);
      assert.doesNotMatch(line, new RegExp(`${CUSTOMER_PHONE}|ABC123`));
      assert.equal(stack, undefined, 'la pila de Prisma repite el mensaje con los datos');
    }
  });

  it('de un error común guarda su tipo, la primera línea del mensaje y la pila', () => {
    const { line, stack } = describeError(new TypeError('x is undefined\nmás detalle'));
    assert.equal(line, 'TypeError: x is undefined');
    assert.match(stack ?? '', /TypeError/);
  });

  describe('en la API', () => {
    let app: TestApp;
    const logged: string[] = [];
    before(async () => {
      app = await startTestApp();
      const capture: LoggerService = { log: () => {}, warn: () => {}, error: (message: unknown) => logged.push(String(message)) };
      app.nest.useLogger(capture);
    });
    after(async () => {
      await app.close();
    });

    it('responde el 500 genérico (sin detalles) y registra método, ruta y usuario', async () => {
      const sales = app.nest.get(SalesService);
      const original = sales.options.bind(sales);
      sales.options = () => Promise.reject(new Error(`falla interna con ${CUSTOMER_PHONE}`));
      try {
        const res = await app.request('GET', '/sales/options');
        assert.equal(res.status, 500);
        assert.deepEqual(res.body, { statusCode: 500, message: 'Internal server error' });
      } finally {
        sales.options = original;
      }
      const line = logged.find((entry) => entry.includes('/api/sales/options'));
      assert.ok(line, `no se registró el error: ${JSON.stringify(logged)}`);
      assert.match(line, /^GET \/api\/sales\/options · usuario admin · Error: falla interna/);
    });

    it('los errores esperados (permiso, validación, no encontrado) no se registran como errores', async () => {
      const before = logged.length;
      await app.vendedor.request('GET', '/cash');
      await app.request('POST', '/sales', { nada: 1 });
      await app.request('GET', '/sales/no-existe');
      assert.equal(logged.length, before);
    });
  });
});
