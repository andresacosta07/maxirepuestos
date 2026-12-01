import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer, Reflector } from '@nestjs/core';
import { startTestApp, type TestApp } from './helpers/test-app';

interface RouteInfo {
  method: string;
  path: string;
  isPublic: boolean;
  roles: string[];
}

/**
 * SECURITY REGRESSION TEST. It lists EVERY route of the API (also the ones added in the future) and checks, against the running
 * server, who can enter each one. A new route is closed to everybody but the administrator unless it is added on purpose to the
 * list of what the salesperson may use (and that decision then shows up in a review).
 */
const PUBLIC_ROUTES = ['GET /api/health', 'GET /api/auth/status', 'POST /api/auth/setup', 'POST /api/auth/login'].sort();

const SALESPERSON_ROUTES = [
  'GET /api/auth/me',
  'POST /api/auth/logout',
  'POST /api/auth/change-pin',
  // Sales and the read-only product lookup inside it.
  'GET /api/sales/options',
  // Solo dice si la caja de hoy está cerrada (para avisar antes de vender); no trae montos.
  'GET /api/sales/register',
  'GET /api/sales',
  'GET /api/sales/collected',
  'POST /api/sales/price-check',
  'POST /api/sales',
  'GET /api/sales/:id',
  'GET /api/sales/:id/receipt.pdf',
  'POST /api/sales/:id/payments',
  'GET /api/catalog/products',
  'GET /api/catalog/filters',
  'GET /api/catalog/products/:id',
].sort();

function listRoutes(app: TestApp): RouteInfo[] {
  const reflector = app.nest.get(Reflector);
  const routes: RouteInfo[] = [];
  for (const module of app.nest.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype;
      if (!controller || !wrapper.instance) continue;
      const base = Reflect.getMetadata(PATH_METADATA, controller) as string | undefined;
      const prototype = Object.getPrototypeOf(wrapper.instance) as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(prototype)) {
        const handler = prototype[name];
        if (typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
        if (method === undefined) continue;
        const sub = Reflect.getMetadata(PATH_METADATA, handler) as string;
        const targets = [handler, controller];
        routes.push({
          method: RequestMethod[method] ?? String(method),
          path: `/api/${[base, sub].filter((part) => part && part !== '/').join('/')}`,
          isPublic: reflector.getAllAndOverride<boolean>('auth:public', targets) === true,
          roles: reflector.getAllAndOverride<string[] | undefined>('auth:roles', targets) ?? ['ADMIN'],
        });
      }
    }
  }
  return routes;
}

const key = (r: RouteInfo): string => `${r.method} ${r.path}`;

describe('seguridad: quién puede entrar a cada ruta (todas)', () => {
  let app: TestApp;
  let routes: RouteInfo[];
  before(async () => {
    app = await startTestApp();
    routes = listRoutes(app);
  });
  after(async () => {
    await app.close();
  });

  it('la lista de rutas se arma bien (si baja de este número, la prueba dejó de ver rutas)', () => {
    assert.ok(routes.length >= 80, `solo se vieron ${routes.length} rutas`);
  });

  it('las únicas rutas públicas son la salud, el estado y el acceso', () => {
    assert.deepEqual(
      routes
        .filter((r) => r.isPublic)
        .map(key)
        .sort(),
      PUBLIC_ROUTES,
    );
  });

  it('el vendedor solo puede usar las rutas de Ventas y de su propia sesión (ni una más)', () => {
    const forSalesperson = routes
      .filter((r) => !r.isPublic && r.roles.includes('VENDEDOR'))
      .map(key)
      .sort();
    assert.deepEqual(forSalesperson, SALESPERSON_ROUTES);
  });

  it('ninguna ruta se abre a roles que no existen', () => {
    for (const route of routes)
      assert.ok(
        route.roles.every((role) => role === 'ADMIN' || role === 'VENDEDOR'),
        key(route),
      );
  });

  it('en el servidor real: sin sesión TODAS las privadas dan 401 y el vendedor recibe 403 en todas las de administrador', async () => {
    const stranger = app.newClient();
    for (const route of routes.filter((r) => !r.isPublic)) {
      const path = route.path.replace(/^\/api/, '').replace(/:[A-Za-z]+/g, 'x');
      const method = route.method as 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
      const body = method === 'GET' || method === 'DELETE' ? undefined : {};
      assert.equal((await stranger.request(method, path, body)).status, 401, `sin sesión: ${key(route)}`);
      if (!route.roles.includes('VENDEDOR')) assert.equal((await app.vendedor.request(method, path, body)).status, 403, `vendedor: ${key(route)}`);
    }
  });

  it('lo que devuelve la API no se guarda en el navegador y las respuestas largas viajan comprimidas', async () => {
    for (const path of ['/health', '/catalogs/categories', '/auth/me']) {
      const res = await app.download(path);
      assert.equal(res.headers.get('cache-control'), 'no-store', path);
    }
    // A list over the compression threshold (1 KB). A raw request, because fetch hides the encoding it already decoded.
    await app.prisma.category.createMany({
      data: Array.from({ length: 20 }, (_, i) => ({
        name: `CATEGORÍA DE PRUEBA ${i + 1}`,
        nameKey: `categoria de prueba ${i + 1}`,
        skuPrefix: `Z${String.fromCharCode(65 + i)}Z`,
      })),
    });
    const { port } = app.nest.getHttpServer().address() as AddressInfo;
    const encoding = await new Promise<string | undefined>((resolve, reject) => {
      const cookie = app.cookie;
      assert.ok(cookie, 'el administrador tiene sesión');
      const request = http.get(
        { host: '127.0.0.1', port, path: '/api/catalogs/categories', headers: { 'accept-encoding': 'gzip', cookie: app.cookie ?? '' } },
        (res) => {
          resolve(`${res.statusCode}:${res.headers['content-encoding']}`);
          res.resume();
        },
      );
      request.on('error', reject);
    });
    assert.equal(encoding, '200:gzip');
  });

  it('las cabeceras de seguridad de helmet están puestas', async () => {
    const res = await app.download('/health');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-powered-by'), null, 'no avisa qué servidor es');
    assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'self'/);
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
  });

  it('las respuestas de error no muestran detalles internos (pila de llamadas, rutas de archivos, SQL)', async () => {
    const responses = [
      await app.request('GET', '/products/no-existe'),
      await app.request('POST', '/products', { raro: true }),
      await app.request('GET', '/ruta-que-no-existe'),
    ];
    for (const res of responses) assert.doesNotMatch(JSON.stringify(res.body), /node_modules|\bat .+\(|\.ts:\d+|SELECT |prisma|C:\\\\/i);
  });
});
