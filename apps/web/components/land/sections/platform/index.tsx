/**
 * Section components of the "platform" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * `moduleTour` is drawn the way the LandPlatform boards draw it (features in a row of four under
 * the words and shots); only the platform page uses that type.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { ModuleBand } from "./module-band";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  moduleTour: ModuleBand as ComponentType<SectionProps<never>>,
};
