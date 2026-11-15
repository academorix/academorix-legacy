/**
 * Section components of the "coach-studio" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { StudioDrills } from "./drills";
import { StudioHero } from "./hero";
import { StudioLine } from "./line";
import { StudioLive } from "./live";
import { StudioSandbox } from "./sandbox";
import { StudioSeason } from "./season";
import { StudioShowcase } from "./showcase";
import { StudioSurfaces } from "./surfaces";
import { StudioWeek } from "./week";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  studioShowcase: StudioShowcase,
  studioHero: StudioHero,
  studioSurfaces: StudioSurfaces,
  studioWeek: StudioWeek,
  studioLive: StudioLive,
  studioDrills: StudioDrills,
  studioLine: StudioLine,
  studioSandbox: StudioSandbox,
  studioSeason: StudioSeason,
} as Record<string, ComponentType<SectionProps<never>>>;
