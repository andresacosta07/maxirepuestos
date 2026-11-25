/** What a category says about where a part goes on the vehicle. */
export interface PlacementRule {
  requiresPosition: boolean;
  requiresSide: boolean;
}

/** The fields the category requires that are still empty, named for a message ("la posición", "el lado"). */
export function missingPlacement(rule: PlacementRule, value: { positionId?: string | null; sideId?: string | null }): string[] {
  const missing: string[] = [];
  if (rule.requiresPosition && !value.positionId) missing.push('la posición');
  if (rule.requiresSide && !value.sideId) missing.push('el lado');
  return missing;
}
