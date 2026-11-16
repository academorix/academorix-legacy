/**
 * Section components of the "ai" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * `/ai` is the Academorix AI journey: `aiJourneyHero` (the session photo dissolving into the
 * brand's bars) and `aiJourney` (six chapters over one sticky stage). Notes: `./JOURNEY-NOTES.md`.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { AiJourneyHero } from "./hero";
import { AiJourney } from "./journey";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  aiJourneyHero: AiJourneyHero as ComponentType<SectionProps<never>>,
  aiJourney: AiJourney as ComponentType<SectionProps<never>>,
};
