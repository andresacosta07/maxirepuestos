import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { newPinSchema } from '@maxi/shared';
import { activeAdmins, emergencyResetPin, EmergencyResetError, randomPin } from '../src/auth/emergency-pin';
import { startTestApp, type TestApp } from './helpers/test-app';

describe('restablecer el PIN de un administrador en una emergencia (npm run admin:reset-pin)', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp();
  });
  after(async () => {
    await app.close();
  });

  /** A separate administrator, so closing its sessions does not sign out the test's own client. */
  async function newAdmin(username: string, pin: string) {
    const res = await app.request<{ id: string }>('POST', '/users', { name: `Jefe ${username}`, username, role: 'ADMIN', pin });
    assert.equal(res.status, 201);
    return res.body.id;
  }

  it('el PIN temporal siempre es uno que la app acepta (6 números, nunca 111111 ni 123456)', () => {
    for (let i = 0; i < 300; i++) {
      const pin = randomPin();
      assert.match(pin, /^\d{6}$/);
      assert.ok(newPinSchema.safeParse(pin).success, pin);
    }
  });

  it('el administrador entra con el PIN temporal, el viejo deja de servir y sus sesiones abiertas se cierran', async () => {
    await newAdmin('jefe1', '4710');
    const before = app.newClient();
    assert.equal((await before.signIn('jefe1', '4710')).status, 200);

    const result = await emergencyResetPin(app.prisma, 'jefe1');
    assert.equal(result.username, 'jefe1');

    assert.equal((await before.request('GET', '/auth/me')).status, 401, 'la sesión que estaba abierta se cierra');
    assert.equal((await app.newClient().signIn('jefe1', '4710')).status, 401, 'el PIN viejo ya no sirve');
    assert.equal((await app.newClient().signIn('jefe1', result.pin)).status, 200, 'el PIN temporal sí sirve');
  });

  it('desbloquea a un administrador bloqueado por intentos fallidos', async () => {
    const id = await newAdmin('jefe2', '5820');
    await app.prisma.user.update({ where: { id }, data: { failedLogins: 0, lockedUntil: new Date(Date.now() + 10 * 60_000) } });
    const result = await emergencyResetPin(app.prisma, 'JEFE2 '); // as typed, with capitals and a space
    assert.equal((await app.newClient().signIn('jefe2', result.pin)).status, 200);
  });

  it('solo sirve para administradores activos: no para vendedores, desactivados ni usuarios que no existen', async () => {
    await assert.rejects(() => emergencyResetPin(app.prisma, 'vende'), EmergencyResetError);
    await assert.rejects(() => emergencyResetPin(app.prisma, 'nadie'), EmergencyResetError);
    const id = await newAdmin('jefe3', '6931');
    await app.request('PATCH', `/users/${id}`, { isActive: false });
    await assert.rejects(() => emergencyResetPin(app.prisma, 'jefe3'), /desactivado/);
    assert.ok(!(await activeAdmins(app.prisma)).some((a) => a.username === 'jefe3'), 'la lista no ofrece administradores desactivados');
  });

  it('queda en la auditoría como emergencia, sin el PIN ni su hash', async () => {
    const id = await newAdmin('jefe4', '7042');
    const result = await emergencyResetPin(app.prisma, 'jefe4');
    const entry = await app.prisma.auditLog.findFirst({ where: { entityId: id, action: 'RESET_PIN' } });
    assert.ok(entry, 'falta el registro de auditoría');
    assert.equal(entry.userId, id);
    assert.deepEqual(JSON.parse(entry.changes ?? '{}'), { emergency: true, via: 'admin:reset-pin' });
    assert.doesNotMatch(entry.changes ?? '', new RegExp(`${result.pin}|\\$2[aby]\\$`));
  });
});
