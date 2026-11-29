/**
 * Section components of the "home" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { HomeAiSidekick } from "./ai-sidekick";
import { AppShowcase, HomeApps } from "./apps";
import {
  AcademyCharts,
  AiTeaser,
  DayTimeline,
  HomeDataBand,
  HomeFacts,
  HomeFeature,
  HomeSafety,
  RtlDemo,
  SafetyHighlight,
  TrustLogos,
} from "./bands";
import { HomeCapabilities } from "./capabilities";
import { HomeDay } from "./day";
import { HomeCta } from "./home-cta";
import { HomeHero } from "./hero";
import { PersonaCards } from "./persona-cards";
import { HomePlatform } from "./platform";
import { HomePricing, PricingTeaser } from "./pricing";
import { SolutionIndex } from "./solution-index";
import { SportGrid } from "./sport-grid";
import { SportSwitcher } from "./sport-switcher";
import { HomeLanguages } from "./languages";
import { HomeSportCards } from "./sport-cards";
import { HomeThread } from "./thread";
import { HomeWebsites } from "./websites";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  homeCta: HomeCta,
  homeHero: HomeHero,
  homeFacts: HomeFacts,
  homePlatform: HomePlatform,
  homeDay: HomeDay,
  homeThread: HomeThread,
  homeSportCards: HomeSportCards,
  homeLanguages: HomeLanguages,
  homeWebsites: HomeWebsites,
  homeAiSidekick: HomeAiSidekick,
  homeSafety: HomeSafety,
  homeFeature: HomeFeature,
  homeDataBand: HomeDataBand,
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
  personaCards: PersonaCards,
  homeCapabilities: HomeCapabilities,
} as Record<string, ComponentType<SectionProps<never>>>;
