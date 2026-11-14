/**
 * Section components of the "white-label" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {};
