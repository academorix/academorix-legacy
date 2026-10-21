/**
 * Guardian-safety (`/safety`), trust-center (`/trust`) and the home-page safety teaser
 * sections. Copy lives here as plain data; each section's illustrative mockup is a coded
 * component chosen by `_type` (components/marketing/safety). Every feature is phrased as
 * what the product enforces — no certification, audit or regulator claims.
 *
 * Children in example data: first names only, no school or location.
 */
import type { Cta, LinkRef, SectionBase } from "./core";
import type { IconKey } from "./icons";

/** A short proof point shown beside a mockup. */
export interface SafetyPoint {
  title: string;
  body: string;
  icon?: IconKey;
}

/* ------------------------------------------------------------------ /safety */

/** One step of the live session tracker (Arrived → … → Picked up). */
export interface TrackerStep {
  key: string;
  label: string;
  /** Example clock time, e.g. "17:04". */
  time: string;
  detail: string;
}

/** Night hero: headline + an animated, delivery-style session tracker with a push toast. */
export interface SafetyTrackerSection extends SectionBase {
  _type: "safetyTracker";
  title: string;
  body: string;
  ctas?: Cta[];
  badge?: string;
  /** Example child (first name only) and session shown in the tracker header. */
  childName: string;
  sessionLabel: string;
  steps: TrackerStep[];
  /** Push notification shown when the last step completes. */
  toast: { app: string; title: string; body: string };
  /** Honesty caption under the mockup, e.g. "Illustrative example". */
  caption: string;
  bullets?: string[];
}

export interface SafePickupSection extends SectionBase {
  _type: "safePickup";
  childName: string;
  /** Authorised pickup people (shown with abstract pictogram "photos"). */
  authorised: { name: string; relation: string }[];
  /** One-time code the coach scans or types. */
  code: string;
  codeExpiry: string;
  /** Unknown pickup: blocked, and who is alerted. */
  blocked: { title: string; detail: string; alerted: string };
  points: SafetyPoint[];
}

export interface AccessLogSection extends SectionBase {
  _type: "accessLog";
  childName: string;
  entries: {
    who: string;
    role: string;
    /** What was opened: "Medical card", "Profile", "Photos". */
    what: string;
    when: string;
    why: string;
  }[];
  points: SafetyPoint[];
  note?: string;
}

export interface PhotoConsentSection extends SectionBase {
  _type: "photoConsent";
  /** Figures in the example team photo; `consent: false` renders blurred. */
  athletes: { name: string; consent: boolean }[];
  /** Consent center toggles, each with its last change. */
  toggles: { label: string; on: boolean; changed: string }[];
  points: SafetyPoint[];
}

export type CredentialStatus = "valid" | "expiring" | "expired";

export interface VerifiedCoachesSection extends SectionBase {
  _type: "verifiedCoaches";
  coaches: {
    name: string;
    role: string;
    credentials: { label: string; expires: string; status: CredentialStatus }[];
  }[];
  /** Warning shown for a coach whose credential has lapsed. */
  blockedMessage: string;
  points: SafetyPoint[];
}

export interface RatioGuardSection extends SectionBase {
  _type: "ratioGuard";
  rules: { group: string; ratio: string }[];
  session: { name: string; time: string; athletes: number; coaches: number; required: number };
  blockedMessage: string;
  points: SafetyPoint[];
}

export interface MedicalCardSection extends SectionBase {
  _type: "medicalCard";
  childName: string;
  sessionLabel: string;
  allergies: string[];
  conditions: string[];
  contacts: { name: string; relation: string }[];
  /** Shown on the locked state outside the session window. */
  lockedMessage: string;
  points: SafetyPoint[];
}

export interface ConcernButtonSection extends SectionBase {
  _type: "concernButton";
  buttonLabel: string;
  /** Routing flow from the button to the Designated Safeguarding Lead. */
  steps: { title: string; body: string }[];
  caseLog: { reference: string; status: string; access: string[] };
  points: SafetyPoint[];
}

export interface MessagingRulesSection extends SectionBase {
  _type: "messagingRules";
  threadTitle: string;
  participants: { name: string; role: string }[];
  thread: { from: string; role: string; text: string; time: string }[];
  rules: SafetyPoint[];
}

export interface EmergencyBroadcastSection extends SectionBase {
  _type: "emergencyBroadcast";
  alert: { kind: string; title: string; body: string; time: string; action: string };
  rollCall: { name: string; confirmed: boolean }[];
  points: SafetyPoint[];
}

export interface AutonomyLadderSection extends SectionBase {
  _type: "autonomyLadder";
  stages: { age: string; title: string; body: string; abilities: string[] }[];
  note: string;
}

export interface DataProtectionSection extends SectionBase {
  _type: "dataProtection";
  /** Example child record: which fields are kept and which are never collected. */
  record: { field: string; kept: boolean }[];
  pillars: SafetyPoint[];
  rights: { title: string; body: string }[];
  link?: LinkRef;
}

/* -------------------------------------------------------------------- home */

/** Compact home-page teaser for guardian safety. Not used on /safety itself. */
export interface SafetyHighlightSection extends SectionBase {
  _type: "safetyHighlight";
  /** Compact pickup card: child, who, when, verification method. */
  pickup: { childName: string; by: string; time: string; method: string };
  stages: string[];
  points: SafetyPoint[];
  link: LinkRef;
}

/* ------------------------------------------------------------------ /trust */

export interface TrustPracticesSection extends SectionBase {
  _type: "trustPractices";
  items: SafetyPoint[];
}

export interface DataResidencySection extends SectionBase {
  _type: "dataResidency";
  /** What stays in-region (the diagram's boxes). */
  stores: string[];
  points: SafetyPoint[];
  note: string;
}

export interface SubProcessorsSection extends SectionBase {
  _type: "subProcessors";
  columns: string[];
  /** One row per purpose; `vendor` names the provider (the section `status` shows when absent). */
  rows: { purpose: string; data: string; region: string; vendor?: string }[];
  status: string;
  note: string;
}

export type RoadmapStatus = "planned" | "inPreparation";

export interface CertRoadmapSection extends SectionBase {
  _type: "certRoadmap";
  items: { name: string; status: RoadmapStatus; body: string }[];
  note: string;
}

export interface DpaRequestSection extends SectionBase {
  _type: "dpaRequest";
  points: string[];
  links: LinkRef[];
}

export interface DisclosureSection extends SectionBase {
  _type: "disclosure";
  /** The security contact email, e.g. "security@academorix.com" (rendered as a mailto link). */
  contact: string;
  guidelines: string[];
  links?: LinkRef[];
}

export type SafetySection =
  | SafetyTrackerSection
  | SafePickupSection
  | AccessLogSection
  | PhotoConsentSection
  | VerifiedCoachesSection
  | RatioGuardSection
  | MedicalCardSection
  | ConcernButtonSection
  | MessagingRulesSection
  | EmergencyBroadcastSection
  | AutonomyLadderSection
  | DataProtectionSection
  | SafetyHighlightSection
  | TrustPracticesSection
  | DataResidencySection
  | SubProcessorsSection
  | CertRoadmapSection
  | DpaRequestSection
  | DisclosureSection;
