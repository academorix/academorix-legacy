import type { RailSection } from "./rail/rail-model";

/*
 * The phone bottom bar's model, pure (R1-15): Home first, then the person's sections in rail order,
 * four slots and then "More" (five targets, each at least 44 px wide at 375 px). What the bar leaves
 * out is in the More sheet, which holds the whole rail.
 */

/** Section slots on the bar; "More" is the fifth target. */
export const BOTTOM_BAR_SECTIONS = 4;

export const HOME_SECTION_ID = "home";

/** Home (when the person may open it), then the rest in rail order, up to `max`. */
export function bottomBarSections(
  sections: readonly RailSection[],
  max = BOTTOM_BAR_SECTIONS,
): RailSection[] {
  const home = sections.filter((s) => s.id === HOME_SECTION_ID);
  const rest = sections.filter((s) => s.id !== HOME_SECTION_ID);
  return [...home, ...rest].slice(0, max);
}

/** Sections the bar leaves to More. */
export function moreSections(
  sections: readonly RailSection[],
  max = BOTTOM_BAR_SECTIONS,
): RailSection[] {
  const shown = new Set(bottomBarSections(sections, max).map((s) => s.id));
  return sections.filter((s) => !shown.has(s.id));
}

/** More is the current mark when the page the person is on sits in a section the bar does not show. */
export function moreHolds(
  sections: readonly RailSection[],
  currentSectionId: string | null,
  max = BOTTOM_BAR_SECTIONS,
): boolean {
  return (
    currentSectionId !== null && moreSections(sections, max).some((s) => s.id === currentSectionId)
  );
}
