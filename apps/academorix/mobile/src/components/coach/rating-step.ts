/**
 * The next rating for the assess-sheet stepper. An unrated attribute (`null`) lands on the
 * midpoint of its range on the first press, whichever button; after that the proposed value
 * is clamped to [min, max]. Returns `null` when nothing changes (no haptic, no write).
 */
export function nextRating(
  current: number | null,
  proposed: number,
  min: number,
  max: number,
): number | null {
  const next =
    current === null ? Math.round((min + max) / 2) : Math.max(min, Math.min(max, proposed));
  return next === current ? null : next;
}
