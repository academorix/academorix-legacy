/**
 * Section components of the "company" area (`/about`, `/contact`, `/careers`): section `_type` →
 * component. The registry (`../registry.tsx`) spreads this map; a type listed here replaces the
 * earlier component (`aboutStory`, `aboutBeliefs`, `aboutCompany` from components/marketing/about).
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { AboutBeliefs, AboutCompany, AboutStory, AboutTeam } from "./about";
import { CareersBand } from "./careers";
import { ContactRoutes, HelpChatBand } from "./contact";
import { CompanyFacts } from "./facts";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  aboutStory: AboutStory as ComponentType<SectionProps<never>>,
  aboutBeliefs: AboutBeliefs as ComponentType<SectionProps<never>>,
  aboutCompany: AboutCompany as ComponentType<SectionProps<never>>,
  aboutTeam: AboutTeam as ComponentType<SectionProps<never>>,
  companyFacts: CompanyFacts as ComponentType<SectionProps<never>>,
  careersBand: CareersBand as ComponentType<SectionProps<never>>,
  contactRoutes: ContactRoutes as ComponentType<SectionProps<never>>,
  helpChatBand: HelpChatBand as ComponentType<SectionProps<never>>,
};
