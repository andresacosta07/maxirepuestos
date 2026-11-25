/**
 * Normalizes text for comparisons and searches: lowercase, no accents,
 * trimmed, with collapsed spaces. "  Rótula   SUPERIOR " -> "rotula superior".
 */
export function normalizeKey(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
