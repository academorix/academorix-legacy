/** Every area's new section types of the 2026-11 redesign, as one union. */
import type { LandHomeSection } from "./home";
import type { LandPricingSection } from "./pricing";
import type { LandFoundingSection } from "./founding";
import type { LandPlatformSection } from "./platform";
import type { LandToursRunSection } from "./tours-run";
import type { LandToursGrowSection } from "./tours-grow";
import type { LandCoachStudioSection } from "./coach-studio";
import type { LandRolesSection } from "./roles";
import type { LandOrgsSection } from "./orgs";
import type { LandSportsSection } from "./sports";
import type { LandSafetySection } from "./safety";
import type { LandTrustSection } from "./trust";
import type { LandAiSection } from "./ai";
import type { LandWhiteLabelSection } from "./white-label";
import type { LandCompanySection } from "./company";
import type { LandDemoSection } from "./demo";
import type { LandAppsSection } from "./apps";
import type { LandLibrarySection } from "./library";
import type { LandFlowsSection } from "./flows";
import type { LandModulesSection } from "./modules";
import type { LandOversightSection } from "./oversight";
import type { LandIntegrationsSection } from "./integrations";
import type { LandAddOnsSection } from "./addons";
import type { LandVerificationSection } from "./verification";
import type { LandAppsStoreSection } from "./apps-store";

export type * from "./home";
export type * from "./pricing";
export type * from "./founding";
export type * from "./platform";
export type * from "./tours-run";
export type * from "./tours-grow";
export type * from "./coach-studio";
export type * from "./roles";
export type * from "./orgs";
export type * from "./sports";
export type * from "./safety";
export type * from "./trust";
export type * from "./ai";
export type * from "./white-label";
export type * from "./company";
export type * from "./demo";
export type * from "./apps";
export type * from "./library";
export type * from "./flows";
export type * from "./modules";
export type * from "./oversight";
export type * from "./integrations";
export type * from "./addons";
export type * from "./verification";
export type * from "./apps-store";

export type LandAreaSection =
  | LandHomeSection
  | LandPricingSection
  | LandFoundingSection
  | LandPlatformSection
  | LandToursRunSection
  | LandToursGrowSection
  | LandCoachStudioSection
  | LandRolesSection
  | LandOrgsSection
  | LandSportsSection
  | LandSafetySection
  | LandTrustSection
  | LandAiSection
  | LandWhiteLabelSection
  | LandCompanySection
  | LandDemoSection
  | LandAppsSection
  | LandLibrarySection
  | LandFlowsSection
  | LandModulesSection
  | LandOversightSection
  | LandIntegrationsSection
  | LandAddOnsSection
  | LandVerificationSection
  | LandAppsStoreSection;
