import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { PrismaClient } from '@prisma/client';

export interface ApiResponse<T = any> {
  status: number;
  body: T;
  headers: Headers;
}

/** An HTTP client with its own cookie jar: one per signed-in person. */
export interface Client {
  /** Calls the real HTTP API (JSON in, JSON out). */
  request: <T = any>(method: string, path: string, body?: unknown) => Promise<ApiResponse<T>>;
  /** Uploads raw bytes (the Excel import). */
  upload: <T = any>(path: string, bytes: Uint8Array) => Promise<ApiResponse<T>>;
  /** Downloads a file (Excel exports) and returns its bytes. */
  download: (path: string) => Promise<{ status: number; contentType: string; disposition: string; headers: Headers; bytes: Uint8Array }>;
  /** Un GET como lo hace la web SOLA (actualización automática): sin el aviso de que la persona está usando la app. */
  background: (path: string) => Promise<ApiResponse>;
  /** Signs in; the cookie is kept for the next calls. */
  signIn: (username: string, pin: string) => Promise<ApiResponse>;
  /** The raw session cookie ("maxi_session=...") or null when signed out. */
  readonly cookie: string | null;
  /** Use a cookie obtained elsewhere (to check that a closed session no longer works). */
  setCookie: (cookie: string | null) => void;
}

export interface SeedIds {
  /** Needs position AND side. */
  punta: string;
  /** Needs the position only. */
  amortiguador: string;
  /** Needs nothing. */
  filtro: string;
  brand: string;
  supplier: string;
  otherSupplier: string;
  location: string;
  position: string;
  side: string;
  adminId: string;
  vendedorId: string;
}

export interface TestApp extends Client {
  prisma: PrismaClient;
  /** Ids of the data every test starts with. */
  ids: SeedIds;
  /** A new client with no session (for the tests that check what an outsider can do). */
  newClient: () => Client;
  /** A client already signed in as the salesperson. */
  vendedor: Client;
  /** The running Nest application (for the tests that inspect its routes). */
  nest: NestExpressApplication;
  close: () => Promise<void>;
}

export const ADMIN = { username: 'admin', pin: '4827', name: 'Administrador' };
export const VENDEDOR = { username: 'vende', pin: '9051', name: 'Vendedor' };
export const TEST_AUTH_SECRET = 'secreto-de-pruebas-que-tiene-mas-de-treinta-y-dos-caracteres';

const API_ROOT = resolve(__dirname, '../../..'); // apps/api (this file runs from dist-test/test/helpers)

/** Creates an empty SQLite file with every migration applied (so the real triggers and constraints are tested). */
function createDatabase(file: string): void {
  execFileSync(process.execPath, [resolve(API_ROOT, '../../node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
    cwd: API_ROOT,
    env: { ...process.env, DATABASE_URL: `file:${file}` },
    stdio: 'pipe',
  });
}

async function seed(prisma: PrismaClient, withUsers: boolean): Promise<SeedIds> {
  const { hashPin } = await import('../../src/auth/pin-hasher');
  const user = async (data: { username: string; name: string; pin: string }, role: string) =>
    withUsers ? (await prisma.user.create({ data: { username: data.username, name: data.name, role, passwordHash: await hashPin(data.pin) } })).id : '';
  const adminId = await user(ADMIN, 'ADMIN');
  const vendedorId = await user(VENDEDOR, 'VENDEDOR');
  // The old "Usuario local" that signed the changes made before there was a login (it cannot sign in).
  await prisma.user.create({ data: { name: 'Usuario local', email: 'admin@maxirepuestos.local', passwordHash: '!', role: 'ADMIN' } });

  await prisma.pricingRule.create({ data: { marginPct: 0.45, ivaPct: 0.19, roundingRule: 'NEAREST_1000' } });
  const category = (name: string, skuPrefix: string, requiresPosition: boolean, requiresSide: boolean) =>
    prisma.category.create({ data: { name, nameKey: name.toLowerCase(), skuPrefix, requiresPosition, requiresSide } });
  const [punta, amortiguador, filtro] = await Promise.all([
    category('PUNTAS', 'PUN', true, true),
    category('AMORTIGUADORES', 'AMO', true, false),
    category('FILTROS', 'FIL', false, false),
  ]);
  const brand = await prisma.brand.create({ data: { name: 'MONROE', nameKey: 'monroe' } });
  const supplier = await prisma.supplier.create({ data: { name: 'ABIN', nameKey: 'abin', email: 'ventas@abin.com', phone: '3001234567', contactName: 'Ana' } });
  const otherSupplier = await prisma.supplier.create({
    data: { name: 'REFAX', nameKey: 'refax', email: 'ventas@refax.com', phone: '3007654321', contactName: 'Luis' },
  });
  const location = await prisma.location.create({ data: { code: 'M8', codeKey: 'm8' } });
  // The migration already creates the default positions and sides.
  const position = await prisma.position.findFirstOrThrow({ where: { nameKey: 'delantera' } });
  const side = await prisma.side.findFirstOrThrow({ where: { nameKey: 'izq' } });
  return {
    punta: punta.id,
    amortiguador: amortiguador.id,
    filtro: filtro.id,
    brand: brand.id,
    supplier: supplier.id,
    otherSupplier: otherSupplier.id,
    location: location.id,
    position: position.id,
    side: side.id,
    adminId,
    vendedorId,
  };
}

function makeClient(baseUrl: string): Client {
  let cookie: string | null = null;

  async function send<T>(method: string, path: string, init: { body?: string | Buffer; contentType?: string; idle?: boolean }): Promise<ApiResponse<T>> {
    const headers: Record<string, string> = {};
    if (init.contentType) headers['Content-Type'] = init.contentType;
    if (cookie) headers.Cookie = cookie;
    if (!init.idle) headers['X-User-Active'] = '1'; // como una persona usando la app (ver USER_ACTIVE_HEADER)
    const response = await fetch(`${baseUrl}${path}`, { method, headers, body: init.body });

    // Keep (or drop) the session cookie the server sends back.
    for (const header of response.headers.getSetCookie()) {
      const [pair = ''] = header.split(';');
      if (pair.startsWith('maxi_session=')) cookie = pair === 'maxi_session=' ? null : pair;
    }
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as T, headers: response.headers };
  }

  const client: Client = {
    request: (method, path, body) => send(method, path, body === undefined ? {} : { body: JSON.stringify(body), contentType: 'application/json' }),
    upload: (path, bytes) => send('POST', path, { body: Buffer.from(bytes), contentType: 'application/octet-stream' }),
    download: async (path) => {
      const response = await fetch(`${baseUrl}${path}`, { headers: cookie ? { Cookie: cookie } : {} });
      return {
        status: response.status,
        contentType: response.headers.get('content-type') ?? '',
        disposition: response.headers.get('content-disposition') ?? '',
        headers: response.headers,
        bytes: new Uint8Array(await response.arrayBuffer()),
      };
    },
    background: (path) => send('GET', path, { idle: true }),
    signIn: (username, pin) => client.request('POST', '/auth/login', { username, pin }),
    get cookie() {
      return cookie;
    },
    setCookie: (value) => {
      cookie = value;
    },
  };
  return client;
}

interface StartOptions {
  /** false = an empty system with no accounts (to test the first-run setup). */
  withUsers?: boolean;
}

/** Boots the whole API on a random port with its own temporary database. The default client is signed in as the administrator. */
export async function startTestApp({ withUsers = true }: StartOptions = {}): Promise<TestApp> {
  const folder = mkdtempSync(join(tmpdir(), 'maxi-test-'));
  const file = join(folder, 'test.db').replace(/\\/g, '/');
  createDatabase(file);

  // These must be set BEFORE the app modules are loaded.
  process.env.DATABASE_URL = `file:${file}`;
  process.env.THROTTLE_LIMIT = '1000000';
  process.env.AUTH_THROTTLE_LIMIT ??= '1000000';
  process.env.AUTH_SECRET = TEST_AUTH_SECRET;

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../../src/app.module');
  const { configureApp } = await import('../../src/app.setup');
  const { PrismaService } = await import('../../src/prisma/prisma.service');

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: false });
  configureApp(app, { corsOrigins: [], webDist: null });
  await app.listen(0, '127.0.0.1');
  const baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api`;
  const prisma = app.get(PrismaService) as unknown as PrismaClient;
  const ids = await seed(prisma, withUsers);

  const admin = makeClient(baseUrl);
  const vendedor = makeClient(baseUrl);
  if (withUsers) {
    await admin.signIn(ADMIN.username, ADMIN.pin);
    await vendedor.signIn(VENDEDOR.username, VENDEDOR.pin);
  }

  return {
    ...admin,
    // The getter of `cookie` must keep pointing at the administrator's jar.
    get cookie() {
      return admin.cookie;
    },
    prisma,
    ids,
    nest: app,
    vendedor,
    newClient: () => makeClient(baseUrl),
    close: async () => {
      await app.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
