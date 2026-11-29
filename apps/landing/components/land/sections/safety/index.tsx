/**
 * Section components of the "safety" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * The guardian safety page (`/safety`, boards LandSafetyPageP1 to P4, canvas v43): `safetyHero`,
 * the feature rows (`safetyRow`), the ratio rules (`ratioGuard`), incidents (`safetyChecks`), the
 * age ladder (`autonomyLadder`), data protection (`dataProtection`), questions in two columns
 * (`safetyQuestions`), the previous / next cards (`safetyNext`) and the generic closing `cta`.
 * The home teaser (`safetyHighlight`) and the trust centre's types belong to other areas.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { SafetyHero } from "./hero";
import {
  AutonomyLadder,
  DataProtection,
  RatioGuard,
  SafetyChecks,
  SafetyNext,
  SafetyQuestions,
  SafetyRowBlock,
} from "./sections";

type Any = ComponentType<SectionProps<never>>;

export const SECTIONS: Record<string, Any> = {
  safetyHero: SafetyHero as Any,
  safetyRow: SafetyRowBlock as Any,
  safetyChecks: SafetyChecks as Any,
  safetyQuestions: SafetyQuestions as Any,
  safetyNext: SafetyNext as Any,
  ratioGuard: RatioGuard as Any,
  autonomyLadder: AutonomyLadder as Any,
  dataProtection: DataProtection as Any,
};
