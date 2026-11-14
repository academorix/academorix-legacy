/**
 * Section components of the "tours-grow" area (the product tours for families, marketing, academy
 * websites, apps and AI): section `_type` → component. The registry (`../registry.tsx`) spreads
 * this map; a type listed here replaces the earlier component.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { GrowCards, GrowPairs, GrowSteps } from "./cards";
import { GrowGroup } from "./group";
import { GrowHero } from "./hero";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  growHero: GrowHero as ComponentType<SectionProps<never>>,
  growGroup: GrowGroup as ComponentType<SectionProps<never>>,
  growCards: GrowCards as ComponentType<SectionProps<never>>,
  growPairs: GrowPairs as ComponentType<SectionProps<never>>,
  growSteps: GrowSteps as ComponentType<SectionProps<never>>,
};
