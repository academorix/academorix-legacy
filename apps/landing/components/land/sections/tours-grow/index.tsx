/**
 * Section components of the "tours-grow" area (what the Websites, Marketing, Reports, Apps,
 * Setup and Shop capability pages draw beyond the template of `../modules`): section `_type` →
 * component.
 * The registry (`../registry.tsx`) spreads this map.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { GrowCards, GrowCase, GrowPlans, GrowPrices, GrowProviders, GrowSteps } from "./blocks";
import { GrowHero } from "./hero";
import { GrowNext } from "./next";
import { GrowList, GrowSplit, GrowWorks } from "./split";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  growHero: GrowHero as ComponentType<SectionProps<never>>,
  growSplit: GrowSplit as ComponentType<SectionProps<never>>,
  growList: GrowList as ComponentType<SectionProps<never>>,
  growWorks: GrowWorks as ComponentType<SectionProps<never>>,
  growCase: GrowCase as ComponentType<SectionProps<never>>,
  growSteps: GrowSteps as ComponentType<SectionProps<never>>,
  growPrices: GrowPrices as ComponentType<SectionProps<never>>,
  growProviders: GrowProviders as ComponentType<SectionProps<never>>,
  growCards: GrowCards as ComponentType<SectionProps<never>>,
  growPlans: GrowPlans as ComponentType<SectionProps<never>>,
  growNext: GrowNext as ComponentType<SectionProps<never>>,
};
