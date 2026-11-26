import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { LoggerService } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DATABASE_BUSY_MESSAGE, describeError, isDatabaseBusy } from '../src/common/unexpected-error.filter';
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

  it('reconoce «base de datos ocupada» por su código de Prisma o el aviso de SQLite, y nada más', () => {
    const known = (code: string) => new Prisma.PrismaClientKnownRequestError('x', { code, clientVersion: 'test' });
    for (const code of ['P1008', 'P2024', 'P2028', 'P2034']) assert.equal(isDatabaseBusy(known(code)), true, code);
    for (const code of ['P2002', 'P2003', 'P2025']) assert.equal(isDatabaseBusy(known(code)), false, code);
    assert.equal(isDatabaseBusy(new Prisma.PrismaClientUnknownRequestError('SqliteFailure: database is locked', { clientVersion: 'test' })), true);
    assert.equal(isDatabaseBusy(new Error('database is locked')), false, 'solo errores de Prisma');
  });

  describe('en la API', () => {
    let app: TestApp;
    const logged: string[] = [];
    const warned: string[] = [];
    before(async () => {
      app = await startTestApp();
      const capture: LoggerService = {
        log: () => {},
        warn: (message: unknown) => warned.push(String(message)),
        error: (message: unknown) => logged.push(String(message)),
      };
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

    it('con la base ocupada responde 503 con un aviso claro (no el error genérico) y lo registra como advertencia (B-14)', async () => {
      const sales = app.nest.get(SalesService);
      const original = sales.options.bind(sales);
      sales.options = () =>
        Promise.reject(
          new Prisma.PrismaClientKnownRequestError('Transaction API error: Unable to start a transaction in the given time.', {
            code: 'P2028',
            clientVersion: 'test',
          }),
        );
      const errorsBefore = logged.length;
      try {
        const res = await app.request('GET', '/sales/options');
        assert.equal(res.status, 503);
        assert.deepEqual(res.body, { statusCode: 503, message: DATABASE_BUSY_MESSAGE });
      } finally {
        sales.options = original;
      }
      assert.equal(logged.length, errorsBefore, 'no es un error del programa');
      assert.ok(
        warned.some((w) => w.includes('/api/sales/options') && w.includes('ocupada')),
        JSON.stringify(warned),
      );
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
