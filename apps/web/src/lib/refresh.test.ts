/// <reference types="node" />
// Esta prueba lee los archivos de la web desde Node (no corre en el navegador): declara sus tipos de Node.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUSINESS_KEYS, CONFIG_KEYS } from './refresh';

const SRC = fileURLToPath(new URL('..', import.meta.url));

/** Todos los archivos .ts/.tsx de la web (sin las pruebas). */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !name.endsWith('.test.ts') ? [path] : [];
  });
}

describe('refresco de datos después de cada acción (M-7)', () => {
  it('toda consulta de la web está en la lista del negocio o en la de configuración (ninguna queda sin refrescar por olvido)', () => {
    const used = new Set<string>();
    for (const file of sourceFiles(SRC)) {
      for (const match of readFileSync(file, 'utf8').matchAll(/queryKey: \['([a-z-]+)'/g)) used.add(match[1] ?? '');
    }
    const known = new Set<string>([...BUSINESS_KEYS, ...CONFIG_KEYS]);
    expect([...used].filter((key) => !known.has(key))).toEqual([]);
    expect(used.size).toBeGreaterThan(15); // la búsqueda sí encontró las consultas
  });

  it('una lista no repite claves de la otra', () => {
    expect(BUSINESS_KEYS.filter((key) => (CONFIG_KEYS as readonly string[]).includes(key))).toEqual([]);
  });
});
