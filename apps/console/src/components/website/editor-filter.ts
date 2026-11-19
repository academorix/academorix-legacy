import type { SiteSectionV2 } from "@academorix/domain";

import { filterByAny } from "../platform/work-surface/filter-model";
import { isLiveKind } from "./website-model";

/*
 * The editor toolbar's ONE Filter menu (owner rule of 16 Nov, W4: never a row of chips). It narrows
 * the section list; kept here, with no React, so a test can run it. The "checked items add up"
 * rule is the shared one (platform/work-surface/filter-model.ts).
 */

/** What the section list can be narrowed to: one Filter menu, never a row of chips. */
export type SectionFilter = "hidden" | "live" | "ai";
export const SECTION_FILTERS = ["hidden", "live", "ai"] as const satisfies readonly SectionFilter[];

/** The sections a filter keeps: any of the chosen kinds of section (none chosen keeps all). */
export function filterSections(
  sections: readonly SiteSectionV2[],
  filters: ReadonlySet<SectionFilter>,
  aiSections: ReadonlySet<string>,
): SiteSectionV2[] {
  return filterByAny<SiteSectionV2, SectionFilter>(sections, filters, {
    hidden: (s) => !!s.hidden,
    live: (s) => isLiveKind(s.kind),
    ai: (s) => aiSections.has(s.id),
  });
}
