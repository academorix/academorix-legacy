/**
 * Section components of the "safety" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * The guardian safety page (`/safety`, boards LandSafetyPageP1 to P4). The page also uses the
 * generic `anchorNav`, `faq` and `cta`. The home teaser (`safetyHighlight`) and the trust centre's
 * types belong to other areas.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { SafetyHero } from "./hero";
import {
  AccessLog,
  AutonomyLadder,
  ConcernButton,
  DataProtection,
  EmergencyBroadcast,
  MedicalCard,
  MessagingRules,
  PhotoConsent,
  RatioGuard,
  SafePickup,
  VerifiedCoaches,
} from "./sections";

type Any = ComponentType<SectionProps<never>>;

export const SECTIONS: Record<string, Any> = {
  safetyTracker: SafetyHero as Any,
  safePickup: SafePickup as Any,
  accessLog: AccessLog as Any,
  photoConsent: PhotoConsent as Any,
  verifiedCoaches: VerifiedCoaches as Any,
  ratioGuard: RatioGuard as Any,
  medicalCard: MedicalCard as Any,
  concernButton: ConcernButton as Any,
  messagingRules: MessagingRules as Any,
  emergencyBroadcast: EmergencyBroadcast as Any,
  autonomyLadder: AutonomyLadder as Any,
  dataProtection: DataProtection as Any,
};
