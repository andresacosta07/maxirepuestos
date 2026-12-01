/**
 * A qué opción de un menú se mueve el foco con el teclado (B-26 de AUDITORIA.md): ↓ y ↑ pasan a la siguiente o la anterior (y
 * dan la vuelta), Inicio y Fin van a la primera y la última. Devuelve null si la tecla no mueve el foco.
 */
export function menuKeyTarget(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  if (key === 'ArrowDown') return (current + 1 + count) % count;
  if (key === 'ArrowUp') return (current - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}
