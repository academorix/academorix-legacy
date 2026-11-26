/**
 * Section components of the "company" area (`/about`, `/contact`, `/careers`, `/press`): section
 * `_type` → component. The registry (`../registry.tsx`) spreads this map; a type listed here
 * replaces the earlier component (`aboutStory`, `aboutCompany` from components/marketing/about;
 * the beliefs are a `featureGrid` since canvas v43).
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { AboutCompany, AboutStory, AboutTeam } from "./about";
import { AboutChapters } from "./about-chapters";
import { AboutProblem } from "./about-problem";
import { CareersBand, CareersHiring, CareersRoles } from "./careers";
import { ContactDesk, ContactRoutes, HelpChatBand } from "./contact";
import { ContactHero } from "./contact-hero";
import { CompanyFacts } from "./facts";
import { CompanyHero } from "./hero";
import { PressDownloads, PressFacts, PressLogos, PressPictures } from "./press";
import { PressColours, PressDrawings, PressGuide, PressSlash, PressType } from "./press-brand";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  companyHero: CompanyHero as ComponentType<SectionProps<never>>,
  aboutStory: AboutStory as ComponentType<SectionProps<never>>,
  aboutProblem: AboutProblem as ComponentType<SectionProps<never>>,
  aboutChapters: AboutChapters as ComponentType<SectionProps<never>>,
  aboutCompany: AboutCompany as ComponentType<SectionProps<never>>,
  aboutTeam: AboutTeam as ComponentType<SectionProps<never>>,
  companyFacts: CompanyFacts as ComponentType<SectionProps<never>>,
  careersBand: CareersBand as ComponentType<SectionProps<never>>,
  careersRoles: CareersRoles as ComponentType<SectionProps<never>>,
  careersHiring: CareersHiring as ComponentType<SectionProps<never>>,
  contactHero: ContactHero as ComponentType<SectionProps<never>>,
  contactDesk: ContactDesk as ComponentType<SectionProps<never>>,
  contactRoutes: ContactRoutes as ComponentType<SectionProps<never>>,
  helpChatBand: HelpChatBand as ComponentType<SectionProps<never>>,
  pressDownloads: PressDownloads as ComponentType<SectionProps<never>>,
  pressLogos: PressLogos as ComponentType<SectionProps<never>>,
  pressPictures: PressPictures as ComponentType<SectionProps<never>>,
  pressFacts: PressFacts as ComponentType<SectionProps<never>>,
  pressColours: PressColours as ComponentType<SectionProps<never>>,
  pressType: PressType as ComponentType<SectionProps<never>>,
  pressGuide: PressGuide as ComponentType<SectionProps<never>>,
  pressSlash: PressSlash as ComponentType<SectionProps<never>>,
  pressDrawings: PressDrawings as ComponentType<SectionProps<never>>,
};
