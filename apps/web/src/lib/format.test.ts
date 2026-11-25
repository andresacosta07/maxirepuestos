import { describe, expect, it } from 'vitest';
import { dash, formatDateTime, formatInt, formatPct } from './format';
import { MAX_MARGIN, fractionToText, textToFraction } from './percent';

describe('formatos de la interfaz', () => {
  it('los porcentajes se muestran como porcentaje (la API guarda fracciones)', () => {
    expect(formatPct(0.45).replace(/\s/g, '')).toBe('45%');
    expect(formatPct(0.155).replace(/\s/g, '')).toMatch(/^15[,.]5%$/);
  });

  it('los enteros llevan separador de miles', () => {
    const text = formatInt(1250000);
    expect(text.replace(/\D/g, '')).toBe('1250000'); // mismos dígitos…
    expect(text.length).toBeGreaterThan(7); // …y con separadores entre ellos
  });

  it('la fecha se muestra en hora de Bogotá (UTC-5), no en UTC', () => {
    // 03:30 UTC del 24 = 22:30 del 23 en Bogotá
    expect(formatDateTime('2026-11-24T03:30:00.000Z')).toMatch(/23/);
    expect(formatDateTime('2026-11-24T03:30:00.000Z')).toMatch(/10:30/);
  });

  it('dash muestra un guion cuando no hay valor', () => {
    expect(dash(null)).toBe('—');
    expect(dash(undefined)).toBe('—');
    expect(dash('')).toBe('—');
    expect(dash('M8')).toBe('M8');
  });
});

describe('utilidad escrita por el usuario', () => {
  it('convierte entre fracción y texto: 0.45 ↔ "45"', () => {
    expect(fractionToText(0.45)).toBe('45');
    expect(fractionToText(0.155)).toBe('15,5');
    expect(fractionToText(null)).toBe('');
    expect(textToFraction('45')).toBe(0.45);
    expect(textToFraction('15,5')).toBe(0.155);
  });

  it('un campo vacío no es un error; un valor inválido o negativo sí', () => {
    expect(textToFraction('')).toBeUndefined();
    expect(textToFraction('  ')).toBeUndefined();
    expect(textToFraction('abc')).toBeNaN();
    expect(textToFraction('-5')).toBeNaN();
  });

  it('el máximo permitido es 1000 %', () => {
    expect(MAX_MARGIN).toBe(10);
  });
});
