// Starts MAXIREPUESTOS and keeps it running: the launcher used by start.bat and `npm run start`.
//  1. If a restore was requested from the app (data/restore-pending.json), it swaps the database file BEFORE anything opens it.
//  2. Applies the database migrations (a copy made by an older version gets the new tables).
//  3. Runs the API. When the API exits with code 75 (restore requested), it goes back to step 1; any other exit ends.
// Usage: node --env-file=.env scripts/serve.mjs
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RESTART_EXIT_CODE = 75;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function databasePath() {
  const url = process.env.DATABASE_URL ?? '';
  if (!url.startsWith('file:')) throw new Error('DATABASE_URL debe ser un archivo SQLite (file:...)');
  const raw = url.slice('file:'.length);
  return isAbsolute(raw) ? raw : resolve(root, 'apps/api/prisma', raw);
}

function applyPendingRestore() {
  const db = databasePath();
  const marker = resolve(db, '..', 'restore-pending.json');
  if (!existsSync(marker)) return;
  const { source, safety } = JSON.parse(readFileSync(marker, 'utf8'));
  if (!existsSync(source)) {
    console.error(`[RESTAURAR] No existe la copia ${source}. No se cambió nada.`);
    rmSync(marker);
    return;
  }
  // SQLite's side files belong to the old database: remove them so states are not mixed.
  for (const extra of [`${db}-wal`, `${db}-shm`]) rmSync(extra, { force: true });
  copyFileSync(source, db);
  rmSync(marker);
  console.log(`[RESTAURAR] Base restaurada desde ${source}. Lo anterior quedó guardado en backups\\${safety}.`);
}

function migrate() {
  const result = spawnSync('npm', ['run', 'db:deploy', '-w', '@maxi/api'], { cwd: root, stdio: 'inherit', shell: true });
  if (result.status !== 0) throw new Error('No se pudieron aplicar las actualizaciones de la base de datos.');
}

function runApi() {
  return new Promise((done) => {
    const child = spawn(process.execPath, ['apps/api/dist/main.js'], { cwd: root, stdio: 'inherit', env: { ...process.env, MAXI_SUPERVISED: '1' } });
    const stop = () => child.kill('SIGINT');
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    child.on('exit', (code) => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      done(code ?? 0);
    });
  });
}

for (;;) {
  applyPendingRestore();
  migrate();
  const code = await runApi();
  if (code !== RESTART_EXIT_CODE) process.exit(code);
  console.log('Reiniciando la aplicación...');
}
