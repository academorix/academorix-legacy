/**
 * Section components of the "white-label" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { WlHero } from "./hero";
import { WlPlaces } from "./places";
import { WlApps, WlKit, WlNext, WlRemove, WlTry } from "./sections";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  wlHero: WlHero,
  wlPlaces: WlPlaces,
  wlKit: WlKit,
  wlTry: WlTry,
  wlRemove: WlRemove,
  wlApps: WlApps,
  wlNext: WlNext,
} as Record<string, ComponentType<SectionProps<never>>>;
