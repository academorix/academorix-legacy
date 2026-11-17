/**
 * Section components of the "coach-studio" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 * The page's closing band uses the generic `cta`.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { StudioLayersHero } from "./hero";
import { StudioKinds } from "./kinds";
import { StudioNext } from "./next";
import { StudioPresent } from "./present";
import { StudioLayerRow } from "./row";
import { StudioRules } from "./rules";
import { StudioSessionPlans } from "./session";
import { StudioScrollStates } from "./states";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  studioLayersHero: StudioLayersHero,
  studioScrollStates: StudioScrollStates,
  studioRules: StudioRules,
  studioLayerRow: StudioLayerRow,
  studioSessionPlans: StudioSessionPlans,
  studioPresent: StudioPresent,
  studioKinds: StudioKinds,
  studioNext: StudioNext,
} as Record<string, ComponentType<SectionProps<never>>>;
