import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { parse } from 'dotenv';
import { parseEnv } from '../src/config';

const SECRET = 'un-secreto-de-pruebas-de-mas-de-treinta-y-dos-caracteres';
const base = { DATABASE_URL: 'file:../../../data/maxirepuestos.db', AUTH_SECRET: SECRET };

const problemsOf = (env: Record<string, string>) => {
  const result = parseEnv({ ...base, ...env });
  return result.ok ? [] : result.problems;
};

describe('variables del .env validadas al arrancar (M-18)', () => {
  it('con lo mínimo arranca y usa los valores por defecto', () => {
    const result = parseEnv(base);
    assert.ok(result.ok);
    assert.equal(result.value.PORT, undefined, 'getConfig usa 3000');
    assert.deepEqual(result.value.CORS_ORIGINS, []);
  });

  it('una variable vacía («THROTTLE_LIMIT=») es lo mismo que no ponerla', () => {
    assert.deepEqual(problemsOf({ THROTTLE_LIMIT: '', PORT: '', CORS_ORIGINS: '', LOGO_PATH: '' }), []);
  });

  it('un valor mal escrito detiene la app y dice cuál variable es (antes apagaba el límite en silencio)', () => {
    for (const [name, value] of [
      ['THROTTLE_LIMIT', 'abc'],
      ['THROTTLE_LIMIT', '0'],
      ['AUTH_THROTTLE_LIMIT', '2.5'],
      ['PORT', '70000'],
      ['CORS_ORIGINS', 'localhost:5173'],
      ['DATABASE_URL', '../data/maxirepuestos.db'],
      ['AUTH_SECRET', 'corto'],
      ['APP_ENV', 'pruebas'],
    ] as const) {
      const problems = problemsOf({ [name]: value });
      assert.ok(
        problems.some((p) => p.startsWith(`${name}:`)),
        `${name}=${value} → ${JSON.stringify(problems)}`,
      );
    }
  });

  it('sin AUTH_SECRET ni DATABASE_URL no arranca', () => {
    const result = parseEnv({});
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.problems.some((p) => p.startsWith('AUTH_SECRET:')) && result.problems.some((p) => p.startsWith('DATABASE_URL:')));
  });

  it('el .env real de este equipo es válido (si existe; nunca muestra los valores, solo el nombre y el problema)', (t) => {
    const file = resolve(__dirname, '../../../../.env');
    if (!existsSync(file)) {
      t.skip('no hay .env en este equipo');
      return;
    }
    const result = parseEnv(parse(readFileSync(file)));
    assert.ok(result.ok, result.ok ? '' : result.problems.join(' | '));
  });
});
