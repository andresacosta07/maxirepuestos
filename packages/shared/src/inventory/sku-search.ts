import { normalizeKey } from '../text';

const SKU_DIGITS = 6;
const MAX_SEARCH_TERMS = 8;
const MAX_TERM_LENGTH = 50;

/** AMO + 123 -> "AMO-000123". */
export function formatSku(prefix: string, sequence: number): string {
  return `${prefix}-${String(sequence).padStart(SKU_DIGITS, '0')}`;
}

/** The text stored in `search_text`: lowercase, no accents, all searchable fields joined. */
export function buildSearchText(parts: ReadonlyArray<string | null | undefined>): string {
  return normalizeKey(parts.filter((part): part is string => !!part).join(' '));
}

/** Splits a user query into normalized terms; every term must match (AND). */
export function searchTerms(query: string): string[] {
  return normalizeKey(query)
    .replace(/[%_\\]/g, ' ') // LIKE wildcards are never part of a search
    .split(' ')
    .filter(Boolean)
    .slice(0, MAX_SEARCH_TERMS)
    .map((term) => term.slice(0, MAX_TERM_LENGTH));
}
