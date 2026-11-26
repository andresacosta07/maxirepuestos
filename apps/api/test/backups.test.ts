import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { BackupsService } from '../src/backups/backups.service';
import { pendingRestoreFile } from '../src/backups/backup-files';
import { EXPECTED_TRIGGERS } from '../src/backups/integrity.service';
import { createProduct } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface BackupList {
  canRestore: boolean;
  backups: Array<{ name: string; kind: string; size: number }>;
}

describe('copias de seguridad', () => {
  let app: TestApp;
  let folder: string;

  before(async () => {
    folder = mkdtempSync(join(tmpdir(), 'maxi-backups-'));
    process.env.BACKUP_DIR = folder;
    app = await startTestApp();
  });
  after(async () => {
    await app.close();
    delete process.env.BACKUP_DIR;
    delete process.env.MAXI_SUPERVISED;
    rmSync(folder, { recursive: true, force: true });
  });

  it('solo el administrador: el vendedor y alguien sin sesión no ven ni bajan copias', async () => {
    assert.equal((await app.vendedor.request('GET', '/backups')).status, 403);
    assert.equal((await app.vendedor.request('POST', '/backups', {})).status, 403);
    assert.equal((await app.newClient().request('GET', '/backups')).status, 401);
  });

  it('crea una copia manual sana, la lista y se descarga; nombres raros o rutas no se aceptan', async () => {
    const made = await app.request<{ name: string; kind: string }>('POST', '/backups', {});
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal(made.body.kind, 'MANUAL');
    assert.ok(existsSync(join(folder, made.body.name)));

    const list = (await app.request<BackupList>('GET', '/backups')).body;
    assert.equal(list.backups[0]?.name, made.body.name);
    const file = await app.download(`/backups/${made.body.name}/download`);
    assert.equal(file.status, 200);
    assert.match(file.headers.get('content-disposition') ?? '', /attachment/);

    for (const bad of ['..%2F..%2F.env', 'otro.db', 'maxirepuestos-x.db']) {
      assert.ok([400, 404].includes((await app.request('GET', `/backups/${bad}/download`)).status), bad);
    }
  });

  it('eliminar: libera espacio, nunca la copia más reciente, y solo el administrador', async () => {
    const older = (await app.request<{ name: string }>('POST', '/backups', {})).body.name;
    const newest = (await app.request<{ name: string }>('POST', '/backups', {})).body.name;
    assert.equal((await app.vendedor.request('DELETE', `/backups/${older}`)).status, 403);
    assert.equal((await app.request('DELETE', `/backups/${newest}`)).status, 422, 'la más reciente se queda');
    assert.equal((await app.request('DELETE', `/backups/${older}`)).status, 200);
    assert.ok(!existsSync(join(folder, older)));
    assert.equal((await app.request('DELETE', `/backups/${older}`)).status, 404);
  });

  it('revisar la información: el archivo está sano y todo cuadra (stock = kardex, ventas, facturas); detecta un stock alterado', async () => {
    const run = async () => (await app.request<{ checks: Array<{ id: string; status: string; detail: string }> }>('GET', '/backups/integrity')).body.checks;
    const first = await run();
    const byId = (checks: typeof first) => Object.fromEntries(checks.map((c) => [c.id, c.status]));
    const status = byId(first);
    for (const id of ['file', 'links', 'stock', 'negative', 'sales', 'bills', 'rules', 'durability'])
      assert.equal(status[id], 'ok', `${id}: ${JSON.stringify(first)}`);
    assert.equal((await app.vendedor.request('GET', '/backups/integrity')).status, 403);

    // Somebody changes the stock outside the app (without a movement): the check notices it.
    const product = await createProduct(app, { initialStock: 3 });
    await app.prisma.$executeRaw`UPDATE "Product" SET "stockOnHand" = "stockOnHand" + 7 WHERE "id" = ${product.id}`;
    assert.equal(byId(await run()).stock, 'error');
    await app.prisma.$executeRaw`UPDATE "Product" SET "stockOnHand" = "stockOnHand" - 7 WHERE "id" = ${product.id}`;
  });

  it('restaurar: pide escribir RESTAURAR, exige el lanzador y una copia sana; guarda la copia previa y deja la restauración lista', async () => {
    const made = (await app.request<{ name: string }>('POST', '/backups', {})).body;
    assert.equal((await app.request('POST', `/backups/${made.name}/restore`, { confirm: 'si' })).status, 400);
    delete process.env.MAXI_SUPERVISED;
    const unsupervised = await app.request('POST', `/backups/${made.name}/restore`, { confirm: 'RESTAURAR' });
    assert.equal(unsupervised.status, 422, `sin el lanzador no: ${JSON.stringify(unsupervised.body)}`);

    process.env.MAXI_SUPERVISED = '1';
    const broken = 'maxirepuestos-2026-01-01T00-00-00-manual.db';
    writeFileSync(join(folder, broken), 'esto no es una base de datos');
    assert.equal((await app.request('POST', `/backups/${broken}/restore`, { confirm: 'RESTAURAR' })).status, 422, 'copia dañada');

    // In the test the process must not exit: replace the restart.
    const service = app.nest.get(BackupsService);
    let restarted = false;
    (service as unknown as { restartSoon: () => void }).restartSoon = () => {
      restarted = true;
    };
    const res = await app.request<{ restarting: boolean; safety: string }>('POST', `/backups/${made.name}/restore`, { confirm: 'RESTAURAR' });
    assert.equal(res.status, 202, JSON.stringify(res.body));
    assert.ok(restarted);
    assert.match(res.body.safety, /-antes-de-restaurar\.db$/);
    assert.ok(existsSync(join(folder, res.body.safety)), 'la copia previa existe');
    const pending = JSON.parse(readFileSync(pendingRestoreFile(), 'utf8')) as { source: string };
    assert.ok(pending.source.endsWith(made.name));
    rmSync(pendingRestoreFile());
    const log = await app.prisma.auditLog.findFirst({ where: { entity: 'Backup', action: 'RESTORE' } });
    assert.ok(log);
  });
});

describe('revisar la información: reglas de protección por nombre (B-17)', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp();
  });
  after(async () => {
    await app.close();
  });

  const rules = async () =>
    (await app.request<{ checks: Array<{ id: string; status: string; detail: string }> }>('GET', '/backups/integrity')).body.checks.find(
      (c) => c.id === 'rules',
    );

  it('la lista de reglas esperadas es exactamente la que crean las migraciones (al agregar una regla, hay que sumarla)', async () => {
    const rows = await app.prisma.$queryRaw<Array<{ name: string }>>`SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name`;
    assert.deepEqual(
      rows.map((r) => r.name),
      [...EXPECTED_TRIGGERS].sort(),
    );
    assert.equal((await rules())?.status, 'ok');
  });

  it('si falta UNA regla (aunque su tabla conserve otras), la revisión dice cuál', async () => {
    await app.prisma.$executeRaw`DROP TRIGGER "SaleLine_no_update"`;
    const check = await rules();
    assert.equal(check?.status, 'error');
    assert.match(check?.detail ?? '', /SaleLine_no_update/);
  });
});
