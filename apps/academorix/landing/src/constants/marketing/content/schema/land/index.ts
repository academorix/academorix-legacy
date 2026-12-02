/** Every area's new section types of the 2026-11 redesign, as one union. */
import type { LandHomeSection } from "./home.constant";
import type { LandPricingSection } from "./pricing.constant";
import type { LandFoundingSection } from "./founding.constant";
import type { LandPlatformSection } from "./platform.constant";
import type { LandToursRunSection } from "./tours-run.constant";
import type { LandToursGrowSection } from "./tours-grow.constant";
import type { LandCoachStudioSection } from "./coach-studio.constant";
import type { LandRolesSection } from "./roles.constant";
import type { LandOrgsSection } from "./orgs.constant";
import type { LandSportsSection } from "./sports.constant";
import type { LandSafetySection } from "./safety.constant";
import type { LandTrustSection } from "./trust.constant";
import type { LandAiSection } from "./ai.constant";
import type { LandWhiteLabelSection } from "./white-label.constant";
import type { LandCompanySection } from "./company.constant";
import type { LandDemoSection } from "./demo.constant";
import type { LandAppsSection } from "./apps.constant";
import type { LandLibrarySection } from "./library.constant";
import type { LandFlowsSection } from "./flows.constant";
import type { LandModulesSection } from "./modules.constant";
import type { LandOversightSection } from "./oversight.constant";
import type { LandIntegrationsSection } from "./integrations.constant";
import type { LandAddOnsSection } from "./addons.constant";
import type { LandVerificationSection } from "./verification.constant";
import type { LandAppsStoreSection } from "./apps-store.constant";

export type * from "./home.constant";
export type * from "./pricing.constant";
export type * from "./founding.constant";
export type * from "./platform.constant";
export type * from "./tours-run.constant";
export type * from "./tours-grow.constant";
export type * from "./coach-studio.constant";
export type * from "./roles.constant";
export type * from "./orgs.constant";
export type * from "./sports.constant";
export type * from "./safety.constant";
export type * from "./trust.constant";
export type * from "./ai.constant";
export type * from "./white-label.constant";
export type * from "./company.constant";
export type * from "./demo.constant";
export type * from "./apps.constant";
export type * from "./library.constant";
export type * from "./flows.constant";
export type * from "./modules.constant";
export type * from "./oversight.constant";
export type * from "./integrations.constant";
export type * from "./addons.constant";
export type * from "./verification.constant";
export type * from "./apps-store.constant";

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
