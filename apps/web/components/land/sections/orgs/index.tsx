/**
 * Section components of the "orgs" area (the Enterprise page, `/enterprise`): section `_type` →
 * component. The registry (`../registry.tsx`) spreads this map; a type listed here replaces the
 * earlier component.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { EntCases } from "./cases";
import { EntContact } from "./contact";
import { EntHero } from "./hero";
import { EntLevel } from "./level";
import { EntNext } from "./next";
import { EntSays } from "./says";
import { EntSecurity } from "./security";
import { EntTimeline } from "./timeline";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  entHero: EntHero,
  entSays: EntSays,
  entTimeline: EntTimeline,
  entLevel: EntLevel,
  entSecurity: EntSecurity,
  entCases: EntCases,
  entContact: EntContact,
  entNext: EntNext,
} as Record<string, ComponentType<SectionProps<never>>>;
