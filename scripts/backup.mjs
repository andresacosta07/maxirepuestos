// Creates a consistent snapshot of the SQLite database using VACUUM INTO.
// Usage: node --env-file=.env scripts/backup.mjs
import { mkdirSync, readdirSync, statSync, unlinkSync, existsSync } from 'node:fs';
import { resolve, join, isAbsolute, basename } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(resolve(process.cwd(), 'apps/api/package.json'));
const { PrismaClient } = require('@prisma/client');
// The retention rules live in packages/shared (with tests); this script only applies them.
const { autoBackupsToDelete, backupFileName, parseBackupKeep } = require('@maxi/shared');

const { keep: KEEP_LAST, valid: keepIsValid } = parseBackupKeep(process.env.BACKUP_KEEP);
if (!keepIsValid) console.warn(`AVISO: BACKUP_KEEP="${process.env.BACKUP_KEEP}" no es un número entero desde 1; se conservan ${KEEP_LAST} copias automáticas.`);
const backupDir = resolve(process.env.BACKUP_DIR ?? 'backups');

// DATABASE_URL is relative to apps/api/prisma (same rule Prisma uses).
const dbUrl = process.env.DATABASE_URL ?? '';
if (!dbUrl.startsWith('file:')) throw new Error('DATABASE_URL debe ser un archivo SQLite (file:...)');
const rawPath = dbUrl.slice('file:'.length);
const dbPath = isAbsolute(rawPath) ? rawPath : resolve(process.cwd(), 'apps/api/prisma', rawPath);
if (!existsSync(dbPath)) throw new Error(`No existe la base de datos: ${dbPath}`);

mkdirSync(backupDir, { recursive: true });

const target = join(backupDir, backupFileName());

const prisma = new PrismaClient();
try {
  // Bound parameter (not string concatenation).
  await prisma.$executeRaw`VACUUM INTO ${target}`;
} finally {
  await prisma.$disconnect();
}

console.log(`Backup creado: ${target} (${(statSync(target).size / 1024).toFixed(0)} KB)`);

// Keep only the most recent AUTOMATIC backups (never the one just made; manual and "antes de restaurar" copies are never deleted here).
for (const old of autoBackupsToDelete(readdirSync(backupDir), KEEP_LAST, basename(target))) {
  unlinkSync(join(backupDir, old));
  console.log(`Backup antiguo eliminado: ${old}`);
}
