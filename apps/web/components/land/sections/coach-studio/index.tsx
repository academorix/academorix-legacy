/**
 * Section components of the "coach-studio" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 * The page's questions, season row and closing band use the generic `faq`, `featureRow` and `cta`.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { StudioLayersHero } from "./hero";
import { StudioLayerRow } from "./row";
import { StudioRules } from "./rules";
import { StudioScrollStates } from "./states";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  studioLayersHero: StudioLayersHero,
  studioScrollStates: StudioScrollStates,
  studioRules: StudioRules,
  studioLayerRow: StudioLayerRow,
} as Record<string, ComponentType<SectionProps<never>>>;
