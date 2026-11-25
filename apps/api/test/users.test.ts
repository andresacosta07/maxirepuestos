import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startTestApp, type TestApp } from './helpers/test-app';

interface UserBody {
  id: string;
  name: string;
  username: string;
  role: string;
  isActive: boolean;
  isLocked: boolean;
  lastLoginAt: string | null;
}

describe('administración de usuarios', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp();
  });
  after(async () => {
    await app.close();
  });

  const newUser = { name: 'Ana Ruiz', username: 'ana', role: 'VENDEDOR', pin: '8026' };

  it('la lista muestra a las personas que pueden entrar, sin el PIN ni su hash, y no al «Usuario local» viejo', async () => {
    const res = await app.request<UserBody[]>('GET', '/users');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.map((u) => u.username).sort(), ['admin', 'vende']);
    assert.doesNotMatch(JSON.stringify(res.body), /passwordHash|\$2[aby]\$|pin/i);
    assert.ok(res.body.find((u) => u.username === 'admin')?.lastLoginAt, 'debe mostrar el último ingreso');
  });

  describe('último ingreso', () => {
    it('se conserva aunque la persona ya haya cerrado sesión, y es «nunca» solo si jamás entró', async () => {
      await app.request('POST', '/users', { name: 'Nunca Entra', username: 'nunca', role: 'VENDEDOR', pin: '3957' });
      const sale = await app.request('POST', '/users', { name: 'Entra Y Sale', username: 'entrasale', role: 'VENDEDOR', pin: '6148' });

      const client = app.newClient();
      await client.signIn('entrasale', '6148');
      await client.request('POST', '/auth/logout');
      assert.equal(await app.prisma.session.count({ where: { userId: sale.body.id } }), 0, 'al salir, la sesión se borra');

      const list = await app.request<UserBody[]>('GET', '/users');
      const byName = (username: string) => list.body.find((u) => u.username === username);
      assert.ok(byName('entrasale')?.lastLoginAt, 'debe recordar cuándo entró aunque ya salió');
      assert.equal(byName('nunca')?.lastLoginAt, null);
    });

    it('muestra el ingreso MÁS reciente', async () => {
      const created = await app.request<UserBody>('POST', '/users', { name: 'Dos Veces', username: 'dosveces', role: 'VENDEDOR', pin: '5172' });
      await app.newClient().signIn('dosveces', '5172');
      const first = (await app.request<UserBody[]>('GET', '/users')).body.find((u) => u.id === created.body.id)?.lastLoginAt;
      await new Promise((resolve) => setTimeout(resolve, 15));
      await app.newClient().signIn('dosveces', '5172');
      const second = (await app.request<UserBody[]>('GET', '/users')).body.find((u) => u.id === created.body.id)?.lastLoginAt;
      assert.ok(first && second && second > first);
    });

    it('un PIN equivocado no cuenta como ingreso', async () => {
      await app.request('POST', '/users', { name: 'Solo Falla', username: 'sololfalla', role: 'VENDEDOR', pin: '7391' });
      await app.newClient().signIn('sololfalla', '0258');
      const user = (await app.request<UserBody[]>('GET', '/users')).body.find((u) => u.username === 'sololfalla');
      assert.equal(user?.lastLoginAt, null);
    });

    it('al editar a alguien, la respuesta también trae su último ingreso', async () => {
      const created = await app.request<UserBody>('POST', '/users', { name: 'Editable', username: 'editable', role: 'VENDEDOR', pin: '8026' });
      await app.newClient().signIn('editable', '8026');
      const edited = await app.request<UserBody>('PATCH', `/users/${created.body.id}`, { name: 'Editable Ok' });
      assert.ok(edited.body.lastLoginAt);
    });
  });

  describe('crear', () => {
    it('crea a la persona y ya puede entrar con su PIN', async () => {
      const res = await app.request<UserBody>('POST', '/users', newUser);
      assert.equal(res.status, 201);
      assert.deepEqual(
        { username: res.body.username, role: res.body.role, isActive: res.body.isActive },
        { username: 'ana', role: 'VENDEDOR', isActive: true },
      );
      assert.equal((await app.newClient().signIn('ana', '8026')).status, 200);
    });

    it('no repite el usuario, ni siquiera con otras mayúsculas', async () => {
      assert.equal((await app.request('POST', '/users', { ...newUser, name: 'Otra Ana' })).status, 409);
      assert.equal((await app.request('POST', '/users', { ...newUser, username: 'ANA' })).status, 409);
    });

    it('valida el PIN, el usuario y el rol', async () => {
      for (const bad of [{ pin: '1234' }, { pin: '12' }, { pin: 'abcd' }, { username: 'a' }, { username: 'con espacio' }, { role: 'BODEGA' }, { name: '' }]) {
        const res = await app.request('POST', '/users', { ...newUser, username: 'otro1', ...bad });
        assert.equal(res.status, 400, JSON.stringify(bad));
      }
    });

    it('el PIN nunca queda guardado en la auditoría', async () => {
      await app.request('POST', '/users', { name: 'Luis', username: 'luis', role: 'ADMIN', pin: '7391' });
      const logs = JSON.stringify(await app.prisma.auditLog.findMany({ where: { entity: 'User', action: 'CREATE' } }));
      assert.ok(!logs.includes('7391'));
    });
  });

  describe('editar', () => {
    it('cambia el nombre y el rol; al cambiar el rol se le cierra la sesión', async () => {
      const created = await app.request<UserBody>('POST', '/users', { name: 'Pedro', username: 'pedro', role: 'VENDEDOR', pin: '3957' });
      const client = app.newClient();
      await client.signIn('pedro', '3957');

      const res = await app.request<UserBody>('PATCH', `/users/${created.body.id}`, { name: 'Pedro Pérez', role: 'ADMIN' });
      assert.equal(res.status, 200);
      assert.deepEqual({ name: res.body.name, role: res.body.role }, { name: 'Pedro Pérez', role: 'ADMIN' });
      assert.equal((await client.request('GET', '/auth/me')).status, 401, 'debe volver a iniciar sesión con su nuevo rol');
    });

    it('desactivar a alguien impide que entre y se puede reactivar', async () => {
      const created = await app.request<UserBody>('POST', '/users', { name: 'Marta', username: 'marta', role: 'VENDEDOR', pin: '6148' });
      await app.request('PATCH', `/users/${created.body.id}`, { isActive: false });
      assert.equal((await app.newClient().signIn('marta', '6148')).status, 401);
      await app.request('PATCH', `/users/${created.body.id}`, { isActive: true });
      assert.equal((await app.newClient().signIn('marta', '6148')).status, 200);
    });

    it('no se puede editar el usuario ni el PIN por esta vía, ni mandar campos desconocidos', async () => {
      assert.equal((await app.request('PATCH', `/users/${app.ids.vendedorId}`, { username: 'otro' })).status, 400);
      assert.equal((await app.request('PATCH', `/users/${app.ids.vendedorId}`, { pin: '4827' })).status, 400);
      assert.equal((await app.request('PATCH', `/users/${app.ids.vendedorId}`, {})).status, 400);
    });

    it('un usuario que no existe, o el «Usuario local» viejo, responden 404', async () => {
      assert.equal((await app.request('PATCH', '/users/no-existe', { isActive: false })).status, 404);
      const legacy = await app.prisma.user.findFirstOrThrow({ where: { username: null } });
      assert.equal((await app.request('PATCH', `/users/${legacy.id}`, { isActive: false })).status, 404);
    });
  });

  describe('siempre queda un administrador', () => {
    it('no se puede desactivar ni bajar de rol al único administrador activo', async () => {
      const onlyAdmin = await startTestApp();
      try {
        assert.equal((await onlyAdmin.request('PATCH', `/users/${onlyAdmin.ids.adminId}`, { isActive: false })).status, 422);
        const demote = await onlyAdmin.request('PATCH', `/users/${onlyAdmin.ids.adminId}`, { role: 'VENDEDOR' });
        assert.equal(demote.status, 422);
        assert.match(JSON.stringify(demote.body), /administrador/);
        assert.equal((await onlyAdmin.request('GET', '/users')).status, 200, 'sigue pudiendo entrar');
      } finally {
        await onlyAdmin.close();
      }
    });

    it('con dos administradores, uno puede dejar de serlo', async () => {
      const two = await startTestApp();
      try {
        const second = await two.request<UserBody>('POST', '/users', { name: 'Segundo', username: 'segundo', role: 'ADMIN', pin: '7391' });
        assert.equal((await two.request('PATCH', `/users/${second.body.id}`, { role: 'VENDEDOR' })).status, 200);
        // y vuelve a quedar uno solo: ya no se puede quitar
        assert.equal((await two.request('PATCH', `/users/${two.ids.adminId}`, { isActive: false })).status, 422);
      } finally {
        await two.close();
      }
    });
  });

  describe('restablecer el PIN', () => {
    it('el administrador pone un PIN nuevo: el viejo deja de servir, se desbloquea y se cierran sus sesiones', async () => {
      const created = await app.request<UserBody>('POST', '/users', { name: 'Rosa', username: 'rosa', role: 'VENDEDOR', pin: '5172' });
      const open = app.newClient();
      await open.signIn('rosa', '5172');
      for (let i = 0; i < 5; i++) await app.newClient().signIn('rosa', '0258'); // se bloquea
      assert.equal((await app.newClient().signIn('rosa', '5172')).status, 429);

      assert.equal((await app.request('POST', `/users/${created.body.id}/reset-pin`, { pin: '9304' })).status, 200);
      assert.equal((await open.request('GET', '/auth/me')).status, 401);
      assert.equal((await app.newClient().signIn('rosa', '5172')).status, 401);
      assert.equal((await app.newClient().signIn('rosa', '9304')).status, 200, 'debe quedar desbloqueada');
    });

    it('rechaza un PIN fácil, y el vendedor no puede restablecer el PIN de nadie', async () => {
      assert.equal((await app.request('POST', `/users/${app.ids.vendedorId}/reset-pin`, { pin: '1111' })).status, 400);
      assert.equal((await app.vendedor.request('POST', `/users/${app.ids.adminId}/reset-pin`, { pin: '9304' })).status, 403);
    });

    it('el restablecimiento queda en la auditoría sin el PIN', async () => {
      await app.request('POST', `/users/${app.ids.vendedorId}/reset-pin`, { pin: '6824' });
      const log = await app.prisma.auditLog.findFirst({ where: { action: 'RESET_PIN', entityId: app.ids.vendedorId } });
      assert.ok(log);
      assert.ok(!JSON.stringify(log).includes('6824'));
    });
  });
});
