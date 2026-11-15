/**
 * Section components of the "home" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { AppShowcase, HomeApps } from "./apps";
import {
  AcademyCharts,
  AiTeaser,
  DayTimeline,
  RtlDemo,
  SafetyHighlight,
  TrustLogos,
} from "./bands";
import { HomeCapabilities } from "./capabilities";
import { PersonaCards } from "./persona-cards";
import { PersonaHero } from "./persona-hero";
import { PlayerCardHolo } from "./player-card-holo";
import { HomePricing, PricingTeaser } from "./pricing";
import { SolutionIndex } from "./solution-index";
import { SportGrid } from "./sport-grid";
import { SportSwitcher } from "./sport-switcher";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  personaHero: PersonaHero,
  trustLogos: TrustLogos,
  solutionIndex: SolutionIndex,
  sportSwitcher: SportSwitcher,
  sportGrid: SportGrid,
  safetyHighlight: SafetyHighlight,
  dayTimeline: DayTimeline,
  academyCharts: AcademyCharts,
  aiTeaser: AiTeaser,
  rtlDemo: RtlDemo,
  appShowcase: AppShowcase,
  homeApps: HomeApps,
  pricingTeaser: PricingTeaser,
  homePricing: HomePricing,
  playerCardHolo: PlayerCardHolo,
  personaCards: PersonaCards,
  homeCapabilities: HomeCapabilities,
} as Record<string, ComponentType<SectionProps<never>>>;
