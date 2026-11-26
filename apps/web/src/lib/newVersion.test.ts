import { describe, expect, it } from 'vitest';
import { RELOAD_COOLDOWN_MS, shouldReload } from './newVersion';

describe('recargar al detectar una versión nueva de la app', () => {
  it('recarga si nunca se había recargado por esto', () => {
    expect(shouldReload(null, 1_000_000)).toBe(true);
  });

  it('no recarga en bucle: espera al menos RELOAD_COOLDOWN_MS entre recargas', () => {
    const now = 1_000_000;
    expect(shouldReload(now - 5_000, now)).toBe(false);
    expect(shouldReload(now - RELOAD_COOLDOWN_MS - 1, now)).toBe(true);
  });

  it('un valor guardado raro no bloquea la recarga', () => {
    expect(shouldReload(Number.NaN, 1_000_000)).toBe(true);
  });
});
