import { config as loadEnv } from 'dotenv';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

// Carga el .env de la raíz (funciona desde apps/api cuando se corre con los workspaces de npm).
loadEnv({ path: resolve(process.cwd(), '../../.env') });

export interface AppConfig {
  port: number;
  corsOrigins: string[];
  /** Carpeta de la web compilada (apps/web/dist). null = la API no sirve la web (desarrollo). */
  webDist: string | null;
}

/** En un .env, «VARIABLE=» (vacía) es lo mismo que no ponerla. */
const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const wholeNumber = (min: number, max: number, hint: string) =>
  z.preprocess(blank, z.coerce.number({ message: hint }).int(hint).min(min, hint).max(max, hint).optional());
const optionalText = z.preprocess(blank, z.string().optional());
const origin = z.string().regex(/^https?:\/\/[^\s/]+$/, 'cada origen es como http://equipo:puerto, sin ruta al final');

/**
 * Todas las variables del .env que usa la API, validadas al arrancar (M-18 de AUDITORIA.md): un valor mal escrito detiene la
 * app con un mensaje claro, en vez de apagar en silencio un límite o una protección.
 */
const envSchema = z.object({
  PORT: wholeNumber(1, 65535, 'un número entero entre 1 y 65535'),
  CORS_ORIGINS: z.preprocess(
    (value) =>
      typeof value === 'string'
        ? value
            .split(',')
            .map((o) => o.trim())
            .filter(Boolean)
        : [],
    z.array(origin),
  ),
  DATABASE_URL: z
    .string({ message: 'falta (ruta del archivo SQLite, p. ej. file:../../../data/maxirepuestos.db)' })
    .startsWith('file:', 'debe empezar con file:'),
  AUTH_SECRET: z
    .string({ message: 'falta (mínimo 32 caracteres; scripts/start.bat lo crea solo)' })
    .min(32, 'mínimo 32 caracteres; scripts/start.bat lo crea solo'),
  THROTTLE_LIMIT: wholeNumber(1, 1_000_000, 'un número entero desde 1 (peticiones por minuto por dirección)'),
  AUTH_THROTTLE_LIMIT: wholeNumber(1, 1_000_000, 'un número entero desde 1 (intentos de acceso por minuto por dirección)'),
  WEB_DIST: optionalText,
  BACKUP_DIR: optionalText,
  BACKUP_CLOUD_DIR: optionalText,
  LOGO_PATH: optionalText,
  /** qa = ambiente de PRUEBAS (copia con datos inventados): la web lo avisa en todas las pantallas. Vacío = producción. */
  APP_ENV: z.preprocess(blank, z.enum(['production', 'qa'], { message: 'debe ser production o qa' }).optional()),
});
export type Env = z.infer<typeof envSchema>;

/** Valida unas variables de entorno (función pura, con pruebas). */
export function parseEnv(env: NodeJS.ProcessEnv): { ok: true; value: Env } | { ok: false; problems: string[] } {
  const result = envSchema.safeParse(env);
  if (result.success) return { ok: true, value: result.data };
  return { ok: false, problems: result.error.issues.map((issue) => `${String(issue.path[0] ?? '.env')}: ${issue.message}`) };
}

/** Las variables del proceso, validadas. Si alguna está mal, detiene todo con la lista de problemas. */
export function readEnv(): Env {
  const parsed = parseEnv(process.env);
  if (!parsed.ok) throw new Error(`Configuración inválida en el archivo .env:\n- ${parsed.problems.join('\n- ')}`);
  return parsed.value;
}

/** Límite general de peticiones por minuto por dirección (THROTTLE_LIMIT; 120 por defecto). */
export function generalRequestsPerMinute(): number {
  return parseLimit('THROTTLE_LIMIT') ?? 120;
}

/** Intentos por minuto por dirección en las rutas de acceso (AUTH_THROTTLE_LIMIT; si no está, el valor propio de cada ruta). */
export function authAttemptsPerMinute(fallback: number): number {
  return parseLimit('AUTH_THROTTLE_LIMIT') ?? fallback;
}

/** Lee solo un límite (se usa al cargar los módulos, antes de getConfig): igual de estricto que readEnv. */
function parseLimit(name: 'THROTTLE_LIMIT' | 'AUTH_THROTTLE_LIMIT'): number | undefined {
  const result = envSchema.shape[name].safeParse(process.env[name]);
  if (!result.success) throw new Error(`Configuración inválida en el archivo .env:\n- ${name}: ${result.error.issues[0]?.message ?? 'valor inválido'}`);
  return result.data;
}

/** WEB_DIST del .env, o la web compilada junto a la API si existe. */
function findWebDist(webDist: string | undefined): string | null {
  const folder = webDist ? resolve(webDist) : resolve(__dirname, '../../web/dist');
  return existsSync(resolve(folder, 'index.html')) ? folder : null;
}

/** El secreto que protege los PIN y las sesiones (AUTH_SECRET del .env). La app no arranca sin uno fuerte. */
export function getAuthSecret(): string {
  const secret = process.env.AUTH_SECRET ?? '';
  if (secret.length < 32) {
    throw new Error('Falta AUTH_SECRET en .env (mínimo 32 caracteres). scripts/start.bat lo crea solo la primera vez.');
  }
  return secret;
}

/** La configuración de arranque: valida TODO el .env (mejor detenerse al arrancar que fallar a mitad del día). */
export function getConfig(): AppConfig {
  const env = readEnv();
  return { port: env.PORT ?? 3000, corsOrigins: env.CORS_ORIGINS, webDist: findWebDist(env.WEB_DIST) };
}
