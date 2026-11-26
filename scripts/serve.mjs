// Arranca MAXIREPUESTOS y lo mantiene corriendo: es el lanzador que usan start.bat y `npm run start`.
//  1. Si desde la app se pidió restaurar una copia (data/restore-pending.json), cambia el archivo de la base ANTES de que nada lo abra.
//  2. Aplica las migraciones de la base (una copia hecha por una versión anterior recibe las tablas nuevas).
//  3. Corre la API. Si la API sale con el código 75 (restauración pedida), vuelve al paso 1; cualquier otra salida termina.
// Todo lo que muestra la app queda también en logs/app-AAAA-MM-DD.log (día de Bogotá, 30 días), para no perder los errores al cerrar la ventana.
// Uso: node --env-file=.env scripts/serve.mjs
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const RESTART_EXIT_CODE = 75;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const LOG_DIR = join(root, 'logs');
const LOG_KEEP_DAYS = 30;
const DAY_MS = 86_400_000;
const ANSI_COLORS = /\x1b\[[0-9;]*m/g; // eslint-disable-line no-control-regex -- removes the console colors from the file
/** El día calendario en Bogotá (UTC-5, sin horario de verano), igual que en el resto de la app. */
const bogotaDay = (time = Date.now()) => new Date(time - 5 * 3_600_000).toISOString().slice(0, 10);

/** Agrega al registro de hoy. Un problema con el registro (disco lleno…) nunca debe detener la app. */
function writeLog(text) {
  try {
    mkdirSync(LOG_DIR, { recursive: true });
    appendFileSync(join(LOG_DIR, `app-${bogotaDay()}.log`), text.replace(ANSI_COLORS, ''));
  } catch {
    // se ignora a propósito
  }
}

const mark = (message) => writeLog(`\n=== ${new Date().toISOString()} · ${message} ===\n`);

/** Borra los registros de más de LOG_KEEP_DAYS días (solo archivos llamados app-AAAA-MM-DD.log). */
function pruneLogs() {
  if (!existsSync(LOG_DIR)) return;
  const oldest = bogotaDay(Date.now() - LOG_KEEP_DAYS * DAY_MS);
  for (const name of readdirSync(LOG_DIR)) {
    const day = /^app-(\d{4}-\d{2}-\d{2})\.log$/.exec(name)?.[1];
    if (day && day < oldest) rmSync(join(LOG_DIR, name), { force: true });
  }
}

/** Muestra la salida de la app en la ventana Y la guarda en el registro. */
function tee(stream, target) {
  stream.on('data', (chunk) => {
    target.write(chunk);
    writeLog(chunk.toString());
  });
}

function databasePath() {
  const url = process.env.DATABASE_URL ?? '';
  if (!url.startsWith('file:')) throw new Error('DATABASE_URL debe ser un archivo SQLite (file:...)');
  const raw = url.slice('file:'.length);
  return isAbsolute(raw) ? raw : resolve(root, 'apps/api/prisma', raw);
}

/**
 * Una copia restaurada trae las sesiones que estaban abiertas en su fecha: no deben volver a servir (misma regla que
 * apps/api/src/backups/offline-restore.ts para la restauración por comandos). Todos inician sesión de nuevo.
 */
function closeAllSessions(file) {
  const db = new DatabaseSync(file);
  try {
    const hasSessions = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'Session'").get();
    if (hasSessions) db.exec('DELETE FROM "Session"');
  } finally {
    db.close();
  }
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
  // Los archivos auxiliares de SQLite son de la base vieja: se borran para no mezclar estados.
  for (const extra of [`${db}-wal`, `${db}-shm`]) rmSync(extra, { force: true });
  copyFileSync(source, db);
  closeAllSessions(db);
  rmSync(marker);
  const message = `[RESTAURAR] Base restaurada desde ${source}. Lo anterior quedó guardado en backups\\${safety}.`;
  console.log(message);
  writeLog(`${message}\n`);
}

function migrate() {
  const result = spawnSync('npm', ['run', 'db:deploy', '-w', '@maxi/api'], { cwd: root, stdio: ['inherit', 'pipe', 'pipe'], shell: true });
  process.stdout.write(result.stdout ?? '');
  process.stderr.write(result.stderr ?? '');
  writeLog(`${result.stdout ?? ''}${result.stderr ?? ''}`);
  if (result.status !== 0) throw new Error('No se pudieron aplicar las actualizaciones de la base de datos.');
}

function runApi() {
  return new Promise((done) => {
    const child = spawn(process.execPath, ['apps/api/dist/main.js'], {
      cwd: root,
      stdio: ['inherit', 'pipe', 'pipe'],
      env: { ...process.env, MAXI_SUPERVISED: '1' },
    });
    tee(child.stdout, process.stdout);
    tee(child.stderr, process.stderr);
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

pruneLogs();
try {
  for (;;) {
    mark('arrancando la aplicación');
    applyPendingRestore();
    migrate();
    const code = await runApi();
    mark(`la aplicación se detuvo (código ${code})`);
    if (code !== RESTART_EXIT_CODE) process.exit(code);
    console.log('Reiniciando la aplicación...');
  }
} catch (error) {
  writeLog(`ERROR: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  throw error;
}
