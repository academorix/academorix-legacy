/**
 * Section components of the "founding" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * Also in this folder, for other pages to mount: `home-bar.tsx` (`FoundingHomeBar`, the home
 * page's announcement bar) and `pricing-callout.tsx` (`FoundingPricingCallout`, above Pro).
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { FoundingApply } from "./apply";
import { FoundingBenefits } from "./benefits";
import { FoundingFaq } from "./faq";
import { FoundingHero } from "./hero";
import { FoundingTerms } from "./terms";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  foundingHero: FoundingHero as ComponentType<SectionProps<never>>,
  foundingBenefits: FoundingBenefits as ComponentType<SectionProps<never>>,
  foundingTerms: FoundingTerms as ComponentType<SectionProps<never>>,
  foundingApply: FoundingApply as ComponentType<SectionProps<never>>,
  foundingFaq: FoundingFaq as ComponentType<SectionProps<never>>,
};
