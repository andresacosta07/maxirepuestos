import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ADMIN, startTestApp, type TestApp } from './helpers/test-app';

// Este archivo corre en su propio proceso: el límite se fija ANTES de cargar la aplicación.
process.env.AUTH_THROTTLE_LIMIT = '3';

describe('límite de intentos de inicio de sesión por dirección', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp({ withUsers: false });
    // Con el límite bajo no se puede iniciar sesión varias veces: el usuario se crea directo en la base de datos.
    const { hashPin } = await import('../src/auth/pin-hasher');
    await app.prisma.user.create({ data: { username: ADMIN.username, name: ADMIN.name, role: 'ADMIN', passwordHash: await hashPin(ADMIN.pin) } });
  });
  after(async () => {
    await app.close();
  });

  it('pasado el límite, la misma dirección recibe 429 aunque el PIN sea correcto', async () => {
    const client = app.newClient();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await client.signIn(ADMIN.username, i < 5 ? '1357' : ADMIN.pin)).status);
    assert.deepEqual(statuses.slice(0, 3), [401, 401, 401]);
    assert.ok(
      statuses.slice(3).every((s) => s === 429),
      `debía bloquear desde el cuarto intento: ${statuses.join(', ')}`,
    );
  });
});
