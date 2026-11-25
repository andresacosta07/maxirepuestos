// Creates a consistent snapshot of the SQLite database using VACUUM INTO.
// Usage: node --env-file=.env scripts/backup.mjs
import { mkdirSync, readdirSync, statSync, unlinkSync, existsSync } from 'node:fs';
import { resolve, join, isAbsolute } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(resolve(process.cwd(), 'apps/api/package.json'));
const { PrismaClient } = require('@prisma/client');

const KEEP_LAST = Number(process.env.BACKUP_KEEP ?? 30);
const backupDir = resolve(process.env.BACKUP_DIR ?? 'backups');

// DATABASE_URL is relative to apps/api/prisma (same rule Prisma uses).
const dbUrl = process.env.DATABASE_URL ?? '';
if (!dbUrl.startsWith('file:')) throw new Error('DATABASE_URL debe ser un archivo SQLite (file:...)');
const rawPath = dbUrl.slice('file:'.length);
const dbPath = isAbsolute(rawPath) ? rawPath : resolve(process.cwd(), 'apps/api/prisma', rawPath);
if (!existsSync(dbPath)) throw new Error(`No existe la base de datos: ${dbPath}`);

mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const target = join(backupDir, `maxirepuestos-${stamp}.db`);

const prisma = new PrismaClient();
try {
  // Bound parameter (not string concatenation).
  await prisma.$executeRaw`VACUUM INTO ${target}`;
} finally {
  await prisma.$disconnect();
}

console.log(`Backup creado: ${target} (${(statSync(target).size / 1024).toFixed(0)} KB)`);

// Keep only the most recent AUTOMATIC backups (the manual ones and the safety copies made before a restore are never deleted here).
const backups = readdirSync(backupDir)
  .filter((f) => /^maxirepuestos-[0-9TZ-]+\.db$/.test(f))
  .sort()
  .reverse();
for (const old of backups.slice(KEEP_LAST)) {
  unlinkSync(join(backupDir, old));
  console.log(`Backup antiguo eliminado: ${old}`);
}
