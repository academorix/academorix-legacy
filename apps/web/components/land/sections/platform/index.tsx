/**
 * Section components of the "platform" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * `moduleTour` is drawn the way the LandPlatform boards draw it (features in a row of four under
 * the words and shots); only the earlier `/features` page uses that type. The `/product` overview
 * (LandProductOverview boards) uses `platformSays`, `platformGroup` and `platformChecklist`
 * under the generic hero.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { ModuleBand } from "./module-band";
import { PlatformChecklist, PlatformGroup, PlatformSays } from "./overview";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  moduleTour: ModuleBand as ComponentType<SectionProps<never>>,
  platformSays: PlatformSays as ComponentType<SectionProps<never>>,
  platformGroup: PlatformGroup as ComponentType<SectionProps<never>>,
  platformChecklist: PlatformChecklist as ComponentType<SectionProps<never>>,
};
