import type { RoundingRule } from './types';

const STEP: Record<RoundingRule, number> = {
  NONE: 1, // whole pesos
  NEAREST_50: 50,
  NEAREST_100: 100,
  NEAREST_1000: 1000,
};

/** Rounds a price to the nearest step, halves go up (517.650 -> 518.000 with NEAREST_1000). */
export function roundPrice(value: number, rule: RoundingRule): number {
  // Clean floating-point noise first, so 518499.99999999994 is treated as 518500.
  const cleaned = Math.round(value * 100) / 100;
  const step = STEP[rule];
  return Math.round(cleaned / step) * step;
}
