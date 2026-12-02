import { describe, expect, it } from 'vitest';
import { routeFromHash } from './route';

describe('pantalla de la dirección', () => {
  it('sin pantalla en la dirección, la app abre en Ventas (decisión del usuario 2026-12-02)', () => {
    expect(routeFromHash('')).toBe('ventas');
    expect(routeFromHash('#/')).toBe('ventas');
  });

  it('una pantalla que no existe también abre Ventas', () => {
    expect(routeFromHash('#/no-existe')).toBe('ventas');
  });

  it('una pantalla nombrada se respeta', () => {
    expect(routeFromHash('#/inventario')).toBe('inventario');
    expect(routeFromHash('#/pedidos')).toBe('pedidos');
  });
});
