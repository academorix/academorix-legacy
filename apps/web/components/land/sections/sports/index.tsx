/**
 * Section components of the "sports" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { SportHero, SportsHero } from "./hero";
import {
  CardGallery,
  PlayerCardBlock,
  SportAttributes,
  SportCompetition,
  SportDirectory,
  SportFacts,
  SportFeatures,
  SportGroups,
  SportLinks,
  SportRegistry,
  SportRoles,
  SportStudio,
  SportStudioModes,
  SportTerminology,
} from "./sections";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  sportsHero: SportsHero,
  sportDirectory: SportDirectory,
  cardGallery: CardGallery,
  sportStudioModes: SportStudioModes,
  sportRegistry: SportRegistry,
  sportHero: SportHero,
  sportFacts: SportFacts,
  sportRoles: SportRoles,
  sportGroups: SportGroups,
  sportCompetition: SportCompetition,
  playerCard: PlayerCardBlock,
  sportStudio: SportStudio,
  sportTerminology: SportTerminology,
  sportAttributes: SportAttributes,
  sportFeatures: SportFeatures,
  sportLinks: SportLinks,
} as Record<string, ComponentType<SectionProps<never>>>;
