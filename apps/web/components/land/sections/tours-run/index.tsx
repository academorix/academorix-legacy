/**
 * Section components of the "tours-run" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * The product tours of the parts an academy runs every day (`/product/schedule`, `/front-desk`,
 * `/safety`, `/coaching`, `/money`). The pages also use the generic `hero`, `anchorNav`,
 * `featureGrid`, `faq` and `cta`.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { TourGrid, TourIntro, TourSplit } from "./tour-blocks";
import { TourRow } from "./tour-row";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  tourRow: TourRow as ComponentType<SectionProps<never>>,
  tourIntro: TourIntro as ComponentType<SectionProps<never>>,
  tourSplit: TourSplit as ComponentType<SectionProps<never>>,
  tourGrid: TourGrid as ComponentType<SectionProps<never>>,
};
