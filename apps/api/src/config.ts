import { config as loadEnv } from 'dotenv';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Loads the root .env (works from apps/api when run through npm workspaces).
loadEnv({ path: resolve(process.cwd(), '../../.env') });

export interface AppConfig {
  port: number;
  corsOrigins: string[];
  /** Folder with the compiled web app (apps/web/dist). null = the API does not serve the web (development). */
  webDist: string | null;
}

/** WEB_DIST from .env, or the compiled web next to the API when it exists. */
function findWebDist(): string | null {
  const folder = process.env.WEB_DIST ? resolve(process.env.WEB_DIST) : resolve(__dirname, '../../web/dist');
  return existsSync(resolve(folder, 'index.html')) ? folder : null;
}

/** The secret that protects PINs and sessions (AUTH_SECRET in .env). The app does not start without a strong one. */
export function getAuthSecret(): string {
  const secret = process.env.AUTH_SECRET ?? '';
  if (secret.length < 32) {
    throw new Error('Falta AUTH_SECRET en .env (mínimo 32 caracteres). scripts/start.bat lo crea solo la primera vez.');
  }
  return secret;
}

export function getConfig(): AppConfig {
  getAuthSecret(); // fail fast: better to stop at startup than to fail at the first sign-in
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT inválido en .env');
  }

  const corsOrigins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return { port, corsOrigins, webDist: findWebDist() };
}
