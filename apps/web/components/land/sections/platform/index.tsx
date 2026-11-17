/**
 * Section components of the "platform" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * The `/product` overview (LandProductOverview boards, canvas v43): its own hero with a tile per
 * capability (`platformHero`), then `platformSays`, `platformGroup` and `platformChecklist`.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { PlatformHero } from "./hero";
import { PlatformChecklist, PlatformGroup, PlatformSays } from "./overview";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  platformHero: PlatformHero as ComponentType<SectionProps<never>>,
  platformSays: PlatformSays as ComponentType<SectionProps<never>>,
  platformGroup: PlatformGroup as ComponentType<SectionProps<never>>,
  platformChecklist: PlatformChecklist as ComponentType<SectionProps<never>>,
};
