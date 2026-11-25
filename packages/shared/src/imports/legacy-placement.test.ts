import { describe, expect, it } from 'vitest';
import { legacyPlacement } from './legacy';

describe('posición y lado mezclados del Excel actual', () => {
  it('separa «DEL IZQ», «DEL » con espacio, «TRAS» escrito bajo el lado e «IZQ-DER»', () => {
    expect(legacyPlacement('DEL', 'IZQ')).toEqual({ position: 'DEL', side: 'IZQ' });
    expect(legacyPlacement('DEL ', 'NA')).toEqual({ position: 'DEL', side: undefined });
    expect(legacyPlacement('DEL', 'DEL IZQ')).toEqual({ position: 'DEL', side: 'IZQ' });
    expect(legacyPlacement(undefined, 'TRAS')).toEqual({ position: 'TRAS', side: undefined });
    expect(legacyPlacement('INF', 'IZQ-DER')).toEqual({ position: 'INF', side: 'IZQ/DER' });
    expect(legacyPlacement('SUPERIOR', undefined)).toEqual({ position: 'SUP', side: undefined });
    expect(legacyPlacement('INFERIOR', 'DER')).toEqual({ position: 'INF', side: 'DER' });
  });

  it('lo ambiguo o desconocido se deja igual para que el reporte lo marque (no se adivina)', () => {
    expect(legacyPlacement('DEL Y TRAS', undefined)).toEqual({ position: 'DEL Y TRAS', side: undefined });
    expect(legacyPlacement('?', 'IZQ')).toEqual({ position: '?', side: 'IZQ' });
    expect(legacyPlacement('DEL', 'ARRIBA')).toEqual({ position: 'DEL', side: 'ARRIBA' });
  });

  it('sin nada escrito no inventa nada', () => {
    expect(legacyPlacement(undefined, undefined)).toEqual({ position: undefined, side: undefined });
    expect(legacyPlacement('', ' ')).toEqual({ position: '', side: ' ' });
  });
});
