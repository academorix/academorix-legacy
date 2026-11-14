/**
 * Section components of the "white-label" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { WlHero } from "./hero";
import { WlApps, WlLooks, WlSurfaces, WlTry } from "./sections";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  wlHero: WlHero,
  wlLooks: WlLooks,
  wlTry: WlTry,
  wlSurfaces: WlSurfaces,
  wlApps: WlApps,
} as Record<string, ComponentType<SectionProps<never>>>;
