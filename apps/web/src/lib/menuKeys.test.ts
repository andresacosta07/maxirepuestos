import { describe, expect, it } from 'vitest';
import { menuKeyTarget } from './menuKeys';

describe('teclado del menú «Más acciones»', () => {
  it('↓ y ↑ pasan a la siguiente o la anterior y dan la vuelta', () => {
    expect(menuKeyTarget('ArrowDown', 0, 3)).toBe(1);
    expect(menuKeyTarget('ArrowDown', 2, 3)).toBe(0);
    expect(menuKeyTarget('ArrowUp', 0, 3)).toBe(2);
    expect(menuKeyTarget('ArrowUp', 1, 3)).toBe(0);
  });

  it('Inicio y Fin van a la primera y la última', () => {
    expect(menuKeyTarget('Home', 2, 3)).toBe(0);
    expect(menuKeyTarget('End', 0, 3)).toBe(2);
  });

  it('otras teclas no mueven el foco; un menú vacío tampoco', () => {
    expect(menuKeyTarget('a', 0, 3)).toBeNull();
    expect(menuKeyTarget('ArrowDown', 0, 0)).toBeNull();
  });

  it('sin foco en ninguna opción (-1), ↓ va a la primera', () => {
    expect(menuKeyTarget('ArrowDown', -1, 3)).toBe(0);
  });
});
