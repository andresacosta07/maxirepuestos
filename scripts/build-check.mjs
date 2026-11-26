// Dice si la app compilada (apps/*/dist) corresponde al código actual.
//   node scripts/build-check.mjs        -> sale con 0 = al día; 1 = hay que compilar (start.bat entonces corre `npm run build`)
//   node scripts/build-check.mjs stamp  -> anota el código que se acaba de compilar (último paso de `npm run build`)
// Compara una huella del CONTENIDO de los archivos, no sus fechas: copiar una versión nueva desde otro PC conserva fechas
// viejas, y aun así debe compilar.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const STAMP = join(root, 'apps/api/dist/build-hash.txt');
const WEB_INDEX = join(root, 'apps/web/dist/index.html');
const API_MAIN = join(root, 'apps/api/dist/main.js');

/** Todo lo que cambia lo que produce `npm run build`. */
const INPUTS = [
  'package.json',
  'package-lock.json',
  'tsconfig.base.json',
  'packages/shared/package.json',
  'packages/shared/tsconfig.json',
  'packages/shared/src',
  'apps/api/package.json',
  'apps/api/tsconfig.json',
  'apps/api/nest-cli.json',
  'apps/api/src',
  'apps/web/package.json',
  'apps/web/tsconfig.json',
  'apps/web/vite.config.ts',
  'apps/web/index.html',
  'apps/web/public',
  'apps/web/src',
];

function filesOf(path) {
  const full = join(root, path);
  if (!existsSync(full)) return [];
  if (!statSync(full).isDirectory()) return [full];
  return readdirSync(full, { withFileTypes: true }).flatMap((entry) => filesOf(relative(root, join(full, entry.name))));
}

function sourceHash() {
  const hash = createHash('sha256');
  const files = INPUTS.flatMap(filesOf)
    .map((file) => relative(root, file).replace(/\\/g, '/'))
    .sort();
  for (const file of files) {
    // Los saltos de línea no cambian la compilación: copias CRLF y LF del mismo código dan la misma huella.
    const content = readFileSync(join(root, file)).toString('latin1').replace(/\r\n/g, '\n');
    hash.update(file).update('\0').update(content, 'latin1').update('\0');
  }
  return hash.digest('hex');
}

if (process.argv[2] === 'stamp') {
  writeFileSync(STAMP, `${sourceHash()}\n`);
  process.exit(0);
}

const reason =
  !existsSync(WEB_INDEX) || !existsSync(API_MAIN)
    ? 'La aplicación no está compilada.'
    : !existsSync(STAMP)
      ? 'No se sabe con qué versión del código se compiló la aplicación.'
      : readFileSync(STAMP, 'utf8').trim() !== sourceHash()
        ? 'El código cambió desde la última compilación.'
        : null;

if (reason) {
  console.log(reason);
  process.exit(1);
}
