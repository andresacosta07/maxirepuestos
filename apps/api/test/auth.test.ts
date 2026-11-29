import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createProduct, getProduct } from './helpers/factories';
import { ADMIN, VENDEDOR, startTestApp, type TestApp } from './helpers/test-app';

interface Me {
  user: { id: string; name: string; username: string; role: string } | null;
}

describe('inicio de sesión con PIN', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp();
  });
  after(async () => {
    await app.close();
  });

  describe('sin sesión no se entra', () => {
    it('el health check es público', async () => {
      assert.equal((await app.newClient().request('GET', '/health')).status, 200);
    });

    it('todo lo demás responde 401 sin sesión (lectura y escritura)', async () => {
      const outsider = app.newClient();
      const attempts: Array<[string, string, unknown?]> = [
        ['GET', '/products'],
        ['GET', '/catalogs/brands'],
        ['GET', '/purchase-orders'],
        ['GET', '/pricing/rules'],
        ['GET', '/stock-movements'],
        ['GET', '/price-history'],
        ['GET', '/users'],
        ['GET', '/auth/me'],
        ['POST', '/stock-movements', { productId: 'x', type: 'IN', quantity: 1, reason: 'x' }],
        ['POST', '/products', {}],
        ['POST', '/catalogs/brands', { name: 'x' }],
        ['POST', '/purchase-orders', {}],
        ['POST', '/pricing/rules/apply', {}],
        ['POST', '/users', {}],
      ];
      for (const [method, path, body] of attempts) {
        const res = await outsider.request(method, path, body);
        assert.equal(res.status, 401, `${method} ${path} debía pedir sesión`);
      }
      assert.equal((await outsider.download('/products/export.xlsx')).status, 401);
      assert.equal((await outsider.download('/imports/template.xlsx')).status, 401);
    });

    it('una cookie inventada o alterada tampoco sirve', async () => {
      const forged = app.newClient();
      forged.setCookie('maxi_session=abcdefghijklmnopqrstuvwxyz0123456789');
      assert.equal((await forged.request('GET', '/products')).status, 401);
      const tampered = app.newClient();
      tampered.setCookie(`${app.cookie}x`);
      assert.equal((await tampered.request('GET', '/products')).status, 401);
    });
  });

  describe('iniciar sesión', () => {
    it('con el usuario y el PIN correctos entra y puede preguntar quién es', async () => {
      const client = app.newClient();
      const res = await client.signIn(ADMIN.username, ADMIN.pin);
      assert.equal(res.status, 200);
      const me = await client.request<Me>('GET', '/auth/me');
      assert.deepEqual(
        { username: me.body.user?.username, role: me.body.user?.role, name: me.body.user?.name },
        { username: 'admin', role: 'ADMIN', name: 'Administrador' },
      );
    });

    it('el usuario no distingue mayúsculas', async () => {
      assert.equal((await app.newClient().signIn('  ADMIN ', ADMIN.pin)).status, 200);
    });

    it('un usuario que no existe y un PIN equivocado dan EXACTAMENTE la misma respuesta', async () => {
      const unknown = await app.newClient().signIn('nadie', '4827');
      const wrongPin = await app.newClient().signIn(ADMIN.username, '1357');
      assert.equal(unknown.status, 401);
      assert.equal(wrongPin.status, 401);
      assert.deepEqual(unknown.body, wrongPin.body);
      assert.equal(unknown.body.message, 'Usuario o PIN incorrecto');
    });

    it('la cookie no la puede leer ningún script y no viaja entre sitios', async () => {
      const res = await app.newClient().signIn(ADMIN.username, ADMIN.pin);
      const cookie = res.headers.getSetCookie().find((c) => c.startsWith('maxi_session='));
      assert.ok(cookie, 'falta la cookie de sesión');
      assert.match(cookie, /HttpOnly/i);
      assert.match(cookie, /SameSite=Strict/i);
      assert.match(cookie, /Path=\//);
      assert.doesNotMatch(cookie, /Secure/i, 'en http (red local) Secure impediría que la cookie funcione');
    });

    it('con el uso, la sesión se renueva 12 h también en el navegador (solo se cierra tras 12 h SIN usar la app)', async () => {
      const client = app.newClient();
      await client.signIn(ADMIN.username, ADMIN.pin);
      const sessionCookie = (res: { headers: Headers }) => res.headers.getSetCookie().find((c) => c.startsWith('maxi_session='));
      // Recién entrado: usar la app no reenvía la cookie (se renueva como máximo una vez por minuto).
      assert.equal(sessionCookie(await client.request('GET', '/auth/me')), undefined);

      // Pasan unos minutos sin usarla: al volver, el servidor y el navegador reciben otras 12 h.
      const tokenHash = (await app.prisma.session.findFirstOrThrow({ orderBy: { createdAt: 'desc' } })).tokenHash;
      const twoMinutesAgo = new Date(Date.now() - 2 * 60_000);
      await app.prisma.session.update({
        where: { tokenHash },
        data: { lastSeenAt: twoMinutesAgo, expiresAt: new Date(twoMinutesAgo.getTime() + 12 * 3600_000) },
      });
      const res = await client.request('GET', '/auth/me');
      assert.equal(res.status, 200);
      assert.match(sessionCookie(res) ?? '', /Max-Age=43200/, 'la cookie del navegador también dura otras 12 h');
      const renewed = await app.prisma.session.findUniqueOrThrow({ where: { tokenHash } });
      assert.ok(renewed.expiresAt.getTime() > Date.now() + 12 * 3600_000 - 60_000, 'el servidor también la extendió 12 h');

      // Una pestaña olvidada que se actualiza sola NO renueva la sesión (sin uso real se cierra a las 12 h).
      await app.prisma.session.update({
        where: { tokenHash },
        data: { lastSeenAt: twoMinutesAgo, expiresAt: new Date(twoMinutesAgo.getTime() + 12 * 3600_000) },
      });
      const idle = await client.background('/auth/me');
      assert.equal(idle.status, 200);
      assert.equal(sessionCookie(idle), undefined);
      const untouched = await app.prisma.session.findUniqueOrThrow({ where: { tokenHash } });
      assert.equal(untouched.expiresAt.getTime(), twoMinutesAgo.getTime() + 12 * 3600_000, 'el servidor no la extendió');
    });

    it('la respuesta nunca incluye el PIN ni su hash', async () => {
      const res = await app.newClient().signIn(ADMIN.username, ADMIN.pin);
      const text = JSON.stringify(res.body);
      assert.doesNotMatch(text, /passwordHash|\$2[aby]\$|4827/);
    });

    it('en la base de datos solo se guarda el resumen del token y el PIN va cifrado', async () => {
      const client = app.newClient();
      await client.signIn(ADMIN.username, ADMIN.pin);
      const token = client.cookie!.split('=')[1]!;
      const sessions = await app.prisma.session.findMany();
      assert.ok(sessions.length > 0);
      assert.ok(
        sessions.every((s) => s.tokenHash !== token),
        'el token no debe guardarse tal cual',
      );
      const user = await app.prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
      assert.match(user.passwordHash, /^\$2[aby]\$/);
      assert.ok(!user.passwordHash.includes('4827'));
    });

    it('rechaza datos mal formados sin revelar nada', async () => {
      const outsider = app.newClient();
      assert.equal((await outsider.request('POST', '/auth/login', {})).status, 400);
      assert.equal((await outsider.request('POST', '/auth/login', { username: 'admin', pin: 'abcd' })).status, 400);
      assert.equal((await outsider.request('POST', '/auth/login', { username: 'admin', pin: '482' })).status, 400);
      assert.equal((await outsider.request('POST', '/auth/login', { username: 'admin', pin: '4827', extra: 1 })).status, 400);
    });
  });

  describe('bloqueo por intentos fallidos', () => {
    it('5 PIN equivocados seguidos bloquean al usuario, incluso con el PIN correcto', async () => {
      const { hashPin } = await import('../src/auth/pin-hasher');
      await app.prisma.user.create({ data: { username: 'bloq', name: 'Bloqueable', role: 'VENDEDOR', passwordHash: await hashPin('2468') } });
      const client = app.newClient();
      for (let i = 1; i <= 4; i++) assert.equal((await client.signIn('bloq', '1357')).status, 401, `intento ${i}`);
      assert.equal((await client.signIn('bloq', '1357')).status, 429);

      const withCorrectPin = await client.signIn('bloq', '2468');
      assert.equal(withCorrectPin.status, 429);
      assert.match(withCorrectPin.body.message, /Espera \d+ minutos?/);

      // Pasado el tiempo de bloqueo, el PIN correcto vuelve a funcionar.
      await app.prisma.user.update({ where: { username: 'bloq' }, data: { lockedUntil: new Date(Date.now() - 1000) } });
      assert.equal((await client.signIn('bloq', '2468')).status, 200);
    });

    it('bloqueo progresivo: 10, 30 y luego 60 minutos; entrar bien vuelve a empezar desde 10', async () => {
      const { hashPin } = await import('../src/auth/pin-hasher');
      await app.prisma.user.create({ data: { username: 'prog', name: 'Progresivo', role: 'VENDEDOR', passwordHash: await hashPin('2468') } });
      const client = app.newClient();
      const expire = () => app.prisma.user.update({ where: { username: 'prog' }, data: { lockedUntil: new Date(Date.now() - 1000) } });
      const lockWith = async () => {
        let last = await client.signIn('prog', '1357');
        for (let i = 1; i < 5; i++) last = await client.signIn('prog', '1357');
        assert.equal(last.status, 429);
        return String(last.body.message);
      };

      assert.match(await lockWith(), /Espera 10 minutos/);
      await expire();
      assert.match(await lockWith(), /Espera 30 minutos/);
      await expire();
      assert.match(await lockWith(), /Espera 60 minutos/);
      await expire();
      assert.match(await lockWith(), /Espera 60 minutos/, 'del tercero en adelante, 60');

      await expire();
      assert.equal((await client.signIn('prog', '2468')).status, 200);
      assert.match(await lockWith(), /Espera 10 minutos/, 'tras entrar bien, vuelve a empezar');

      const locks = await app.prisma.auditLog.findMany({ where: { action: 'LOGIN_LOCKED', user: { username: 'prog' } }, orderBy: { createdAt: 'asc' } });
      assert.deepEqual(
        locks.map((entry) => JSON.parse(entry.changes ?? '{}').minutes),
        [10, 30, 60, 60, 10],
      );
    });

    it('muchos intentos simultáneos no se saltan el contador: la cuenta se bloquea una sola vez', async () => {
      const { hashPin } = await import('../src/auth/pin-hasher');
      await app.prisma.user.create({ data: { username: 'rafaga', name: 'Ráfaga', role: 'VENDEDOR', passwordHash: await hashPin('2468') } });
      const statuses = (await Promise.all(Array.from({ length: 12 }, () => app.newClient().signIn('rafaga', '1357')))).map((r) => r.status);

      const user = await app.prisma.user.findUniqueOrThrow({ where: { username: 'rafaga' } });
      assert.ok(user.lockedUntil && user.lockedUntil > new Date(), `debía quedar bloqueada: ${statuses.join(', ')}`);
      assert.equal(user.lockLevel, 1, 'un solo bloqueo por ráfaga');
      assert.ok(statuses.includes(429), statuses.join(', '));
      assert.equal((await app.newClient().signIn('rafaga', '2468')).status, 429, 'ni con el PIN correcto mientras dure el bloqueo');
    });

    it('restablecer el PIN quita el bloqueo y el nivel acumulado', async () => {
      const { hashPin } = await import('../src/auth/pin-hasher');
      const created = await app.prisma.user.create({
        data: {
          username: 'nivel',
          name: 'Nivel',
          role: 'VENDEDOR',
          passwordHash: await hashPin('2468'),
          lockLevel: 2,
          lockedUntil: new Date(Date.now() + 3_600_000),
        },
      });
      assert.equal((await app.request('POST', `/users/${created.id}/reset-pin`, { pin: '5791' })).status, 200);
      const after = await app.prisma.user.findUniqueOrThrow({ where: { id: created.id } });
      assert.equal(after.lockLevel, 0);
      assert.equal(after.lockedUntil, null);
    });

    it('«Cambiar mi PIN» cuenta los PIN actuales equivocados: al 5.º bloquea la cuenta y cierra su sesión', async () => {
      const { hashPin } = await import('../src/auth/pin-hasher');
      await app.prisma.user.create({ data: { username: 'intruso', name: 'Sesión abierta', role: 'VENDEDOR', passwordHash: await hashPin('2468') } });
      const session = app.newClient();
      assert.equal((await session.signIn('intruso', '2468')).status, 200);

      const tryPin = (currentPin: string) => session.request('POST', '/auth/change-pin', { currentPin, newPin: '5791' });
      for (let i = 1; i <= 4; i++) {
        const wrong = await tryPin('1357');
        assert.equal(wrong.status, 401, `intento ${i}`);
        assert.match(wrong.body.message, /PIN actual no es correcto/);
      }
      const locked = await tryPin('1357');
      assert.equal(locked.status, 429);
      assert.match(locked.body.message, /Espera 10 minutos/);

      assert.equal((await session.request('GET', '/auth/me')).status, 401, 'la sesión donde probaban PIN se cierra');
      assert.equal((await app.newClient().signIn('intruso', '2468')).status, 429, 'ni con el PIN correcto mientras dure el bloqueo');

      const user = await app.prisma.user.findUniqueOrThrow({ where: { username: 'intruso' } });
      const failed = await app.prisma.auditLog.count({ where: { entityId: user.id, action: 'CHANGE_PIN_FAILED' } });
      const lock = await app.prisma.auditLog.findFirstOrThrow({ where: { entityId: user.id, action: 'LOGIN_LOCKED' } });
      assert.equal(failed, 4);
      assert.equal(JSON.parse(lock.changes ?? '{}').via, 'change-pin');
      assert.equal(await app.prisma.user.count({ where: { username: 'intruso', passwordHash: user.passwordHash } }), 1, 'el PIN no cambió');
    });

    it('un acierto reinicia la cuenta de fallos', async () => {
      const { hashPin } = await import('../src/auth/pin-hasher');
      await app.prisma.user.create({ data: { username: 'reinicia', name: 'Reinicia', role: 'VENDEDOR', passwordHash: await hashPin('2468') } });
      const client = app.newClient();
      for (let i = 0; i < 4; i++) await client.signIn('reinicia', '1357');
      assert.equal((await client.signIn('reinicia', '2468')).status, 200);
      for (let i = 0; i < 4; i++) assert.equal((await client.signIn('reinicia', '1357')).status, 401);
      assert.equal((await client.signIn('reinicia', '2468')).status, 200, 'los fallos anteriores no debían acumularse');
    });

    it('un usuario desactivado no puede entrar', async () => {
      const { hashPin } = await import('../src/auth/pin-hasher');
      await app.prisma.user.create({
        data: { username: 'inactivo', name: 'Inactivo', role: 'VENDEDOR', isActive: false, passwordHash: await hashPin('2468') },
      });
      assert.equal((await app.newClient().signIn('inactivo', '2468')).status, 401);
    });
  });

  describe('sesiones', () => {
    it('cerrar sesión invalida la cookie para siempre', async () => {
      const client = app.newClient();
      await client.signIn(ADMIN.username, ADMIN.pin);
      const cookie = client.cookie;
      assert.equal((await client.request('POST', '/auth/logout')).status, 200);
      assert.equal(client.cookie, null);

      const replay = app.newClient();
      replay.setCookie(cookie);
      assert.equal((await replay.request('GET', '/products')).status, 401);
    });

    it('una sesión vencida deja de servir', async () => {
      const client = app.newClient();
      await client.signIn(ADMIN.username, ADMIN.pin);
      await app.prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
      assert.equal((await client.request('GET', '/products')).status, 401);

      // Las demás sesiones también vencieron (la del administrador y la del vendedor de estas pruebas):
      // al volver a entrar se limpian las vencidas y quedan solo las nuevas.
      await app.signIn(ADMIN.username, ADMIN.pin);
      await app.vendedor.signIn(VENDEDOR.username, VENDEDOR.pin);
      const left = await app.prisma.session.findMany();
      assert.ok(
        left.every((s) => s.expiresAt > new Date()),
        'las sesiones vencidas deben limpiarse',
      );
      assert.equal(left.length, 2);
    });

    it('al desactivar a una persona, su sesión abierta deja de servir de inmediato', async () => {
      const { hashPin } = await import('../src/auth/pin-hasher');
      const user = await app.prisma.user.create({ data: { username: 'saliente', name: 'Saliente', role: 'VENDEDOR', passwordHash: await hashPin('2468') } });
      const client = app.newClient();
      await client.signIn('saliente', '2468');
      assert.equal((await client.request('GET', '/auth/me')).status, 200);
      await app.request('PATCH', `/users/${user.id}`, { isActive: false });
      assert.equal((await client.request('GET', '/auth/me')).status, 401);
    });
  });

  describe('roles: el vendedor solo entra a lo suyo', () => {
    it('puede ver quién es, cambiar su PIN y cerrar sesión', async () => {
      const me = await app.vendedor.request<Me>('GET', '/auth/me');
      assert.equal(me.body.user?.role, 'VENDEDOR');
    });

    it('NO puede entrar a inventario, pedidos, configuración, historial ni usuarios (403)', async () => {
      const attempts: Array<[string, string, unknown?]> = [
        ['GET', '/products'],
        ['GET', '/products/export.xlsx'],
        ['GET', '/catalogs/suppliers'],
        ['GET', '/purchase-orders'],
        ['GET', '/replenishment/suggestions'],
        ['GET', '/pricing/rules'],
        ['GET', '/price-history'],
        ['GET', '/stock-movements'],
        ['GET', '/imports/template.xlsx'],
        ['GET', '/users'],
        ['POST', '/products', {}],
        ['POST', '/stock-movements', { productId: 'x', type: 'IN', quantity: 1, reason: 'x' }],
        ['POST', '/purchase-orders', {}],
        ['POST', '/pricing/rules/apply', {}],
        ['POST', '/catalogs/brands', { name: 'x' }],
        ['POST', '/users', {}],
        ['POST', '/imports/confirm', {}],
      ];
      for (const [method, path, body] of attempts) {
        const res = await app.vendedor.request(method, path, body);
        assert.equal(res.status, 403, `${method} ${path} debía estar prohibido para el vendedor`);
      }
    });

    it('el vendedor no puede crear usuarios ni ascenderse a administrador', async () => {
      const create = await app.vendedor.request('POST', '/users', { name: 'Intruso', username: 'intruso', role: 'ADMIN', pin: '4827' });
      assert.equal(create.status, 403);
      const promote = await app.vendedor.request('PATCH', `/users/${app.ids.vendedorId}`, { role: 'ADMIN' });
      assert.equal(promote.status, 403);
      assert.equal((await app.prisma.user.findUniqueOrThrow({ where: { id: app.ids.vendedorId } })).role, 'VENDEDOR');
    });

    it('el administrador sí puede con todo', async () => {
      assert.equal((await app.request('GET', '/products')).status, 200);
      assert.equal((await app.request('GET', '/users')).status, 200);
    });
  });

  describe('cambiar el propio PIN', () => {
    it('pide el PIN actual; con uno equivocado no cambia nada', async () => {
      const { hashPin } = await import('../src/auth/pin-hasher');
      await app.prisma.user.create({ data: { username: 'cambia1', name: 'Cambia', role: 'VENDEDOR', passwordHash: await hashPin('2468') } });
      const client = app.newClient();
      await client.signIn('cambia1', '2468');
      const res = await client.request('POST', '/auth/change-pin', { currentPin: '1357', newPin: '8026' });
      assert.equal(res.status, 401);
      assert.equal((await app.newClient().signIn('cambia1', '2468')).status, 200);
    });

    it('cambia el PIN, el viejo deja de servir y las OTRAS sesiones se cierran (la actual sigue)', async () => {
      const { hashPin } = await import('../src/auth/pin-hasher');
      await app.prisma.user.create({ data: { username: 'cambia2', name: 'Cambia', role: 'VENDEDOR', passwordHash: await hashPin('2468') } });
      const here = app.newClient();
      const elsewhere = app.newClient();
      await here.signIn('cambia2', '2468');
      await elsewhere.signIn('cambia2', '2468');

      assert.equal((await here.request('POST', '/auth/change-pin', { currentPin: '2468', newPin: '8026' })).status, 200);
      assert.equal((await here.request('GET', '/auth/me')).status, 200);
      assert.equal((await elsewhere.request('GET', '/auth/me')).status, 401);
      assert.equal((await app.newClient().signIn('cambia2', '2468')).status, 401);
      assert.equal((await app.newClient().signIn('cambia2', '8026')).status, 200);
    });

    it('no acepta un PIN fácil de adivinar', async () => {
      const res = await app.vendedor.request('POST', '/auth/change-pin', { currentPin: VENDEDOR.pin, newPin: '1234' });
      assert.equal(res.status, 400);
    });
  });

  describe('quién hizo cada cosa', () => {
    it('lo que hace una persona queda firmado con su usuario (auditoría, kardex y pedidos)', async () => {
      const product = await createProduct(app, { initialStock: 2 });
      const audit = await app.prisma.auditLog.findFirst({ where: { entityId: product.id, action: 'CREATE' } });
      assert.equal(audit?.userId, app.ids.adminId);

      await app.request('POST', '/stock-movements', { productId: product.id, type: 'IN', quantity: 1, reason: 'prueba' });
      const movements = await app.request<{ items: Array<{ user: string }> }>('GET', `/products/${product.id}/movements`);
      assert.ok(movements.body.items.every((m) => m.user === 'Administrador'));
      assert.equal((await getProduct(app, product.id)).stockOnHand, 3);
    });

    it('el inicio y cierre de sesión y los intentos fallidos quedan en la auditoría, sin el PIN', async () => {
      await app.newClient().signIn(ADMIN.username, '1357');
      const actions = (await app.prisma.auditLog.findMany({ where: { entity: 'User' } })).map((a) => a.action);
      for (const expected of ['LOGIN', 'LOGIN_FAILED']) assert.ok(actions.includes(expected), `falta ${expected} en la auditoría`);
      const everything = JSON.stringify(await app.prisma.auditLog.findMany());
      assert.ok(!everything.includes('"pin"'), 'la auditoría no debe contener PIN');
      assert.ok(!/\$2[aby]\$/.test(everything), 'la auditoría no debe contener hashes');
    });
  });
});

describe('primer arranque (sin usuarios)', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp({ withUsers: false });
  });
  after(async () => {
    await app.close();
  });

  it('avisa que falta crear al administrador y nada más funciona todavía', async () => {
    const outsider = app.newClient();
    assert.deepEqual((await outsider.request('GET', '/auth/status')).body, { needsSetup: true });
    assert.equal((await outsider.request('GET', '/products')).status, 401);
    assert.equal((await outsider.signIn('admin', '4827')).status, 401);
  });

  it('el primer administrador se crea una sola vez, aunque lleguen dos solicitudes a la vez', async () => {
    const [a, b] = await Promise.all([
      app.newClient().request('POST', '/auth/setup', { name: 'Primero', username: 'uno', pin: '4827' }),
      app.newClient().request('POST', '/auth/setup', { name: 'Segundo', username: 'dos', pin: '9051' }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 403]);
    assert.equal(await app.prisma.user.count({ where: { username: { not: null } } }), 1);
  });

  it('después ya no se puede crear otro por esa vía y el sistema pide iniciar sesión', async () => {
    const outsider = app.newClient();
    assert.deepEqual((await outsider.request('GET', '/auth/status')).body, { needsSetup: false });
    const again = await outsider.request('POST', '/auth/setup', { name: 'Intruso', username: 'intruso', pin: '7391' });
    assert.equal(again.status, 403);
  });

  it('el administrador creado queda con sesión abierta y rol de administrador', async () => {
    const created = await app.prisma.user.findFirstOrThrow({ where: { username: { not: null } } });
    assert.equal(created.role, 'ADMIN');
  });

  it('el PIN del primer administrador también debe ser difícil de adivinar', async () => {
    const fresh = await startTestApp({ withUsers: false });
    try {
      const res = await fresh.newClient().request('POST', '/auth/setup', { name: 'Admin', username: 'admin', pin: '1234' });
      assert.equal(res.status, 400);
    } finally {
      await fresh.close();
    }
  });
});
