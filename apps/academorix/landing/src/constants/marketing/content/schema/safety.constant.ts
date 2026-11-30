/**
 * Guardian-safety (`/safety`), trust-center (`/trust`) and the home-page safety teaser
 * sections. Copy lives here as plain data; each section's illustrative mockup is a coded
 * component chosen by `_type` (components/marketing/safety). Every feature is phrased as
 * what the product enforces — no certification, audit or regulator claims.
 *
 * Children in example data: first names only, no school or location.
 */
import type { LinkRef, SectionBase } from "./core.constant";
import type { IconKey } from "./icons.constant";
import type { ProductShot } from "./land.constant";
import type { TrustResidencyMap } from "./land/trust.constant";

/** A short proof point shown beside a mockup. */
export interface SafetyPoint {
  title: string;
  body: string;
  icon?: IconKey;
}

/* ------------------------------------------------------------------ /safety */

export interface RatioGuardSection extends SectionBase {
  _type: "ratioGuard";
  rules: { group: string; ratio: string }[];
  session: { name: string; time: string; athletes: number; coaches: number; required: number };
  blockedMessage: string;
  points: SafetyPoint[];
  /** 2026-11 design: the label over the rules ("Example rules"). */
  rulesLabel?: string;
  /** 2026-11 design: the chip beside that label ("Each academy sets its own"). */
  rulesNote?: string;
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
  /** `kind` picks the right's icon (2026-11 design). */
  rights: { title: string; body: string; kind?: DataRightKind }[];
  link?: LinkRef;
  /** 2026-11 design: the headings over the two columns of `record` ("Kept", "Never"). */
  keptLabel?: string;
  neverLabel?: string;
}

/** A family's right over its data, by what it does (picks the icon). */
export type DataRightKind = "export" | "correct" | "delete";

/* -------------------------------------------------------------------- home */

/** Compact home-page teaser for guardian safety. Not used on /safety itself. */
export interface SafetyHighlightSection extends SectionBase {
  _type: "safetyHighlight";
  /** Compact pickup card: child, who, when, verification method. */
  pickup: { childName: string; by: string; time: string; method: string };
  stages: string[];
  points: SafetyPoint[];
  link: LinkRef;
  /** The family app's pickup screen (the 2026-11 design), beside the points. */
  shot?: ProductShot;
  /** One line under the points ("In every plan. Child safety is never counted …"). */
  note?: string;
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
  /** 2026-11 design: the residency map and its list (`schema/land/trust.ts`). */
  map?: TrustResidencyMap;
}

export interface SubProcessorsSection extends SectionBase {
  _type: "subProcessors";
  columns: string[];
  /**
   * One row per purpose; `vendor` names the provider (the section `status` shows when absent).
   * 2026-11 design: `country` (ISO code in lower case, `ae`, `us`, `eu`) draws a flag beside the region.
   */
  rows: { purpose: string; data: string; region: string; vendor?: string; country?: string }[];
  status: string;
  note: string;
}

export type RoadmapStatus = "planned" | "inPreparation";

export interface CertRoadmapSection extends SectionBase {
  _type: "certRoadmap";
  items: { name: string; status: RoadmapStatus; body: string }[];
  /** Under each item's body; empty or absent when there is nothing to add. */
  note?: string;
  /** 2026-11 design: the chip's word for each status ("Planned", "In preparation"). */
  statusLabels?: Record<RoadmapStatus, string>;
}

export interface DpaRequestSection extends SectionBase {
  _type: "dpaRequest";
  points: string[];
  links: LinkRef[];
  /** 2026-11 design: one line beside the form's button ("Takes a minute. …"). */
  formNote?: string;
}

export interface DisclosureSection extends SectionBase {
  _type: "disclosure";
  /** The security contact email, e.g. "security@academorix.com" (rendered as a mailto link). */
  contact: string;
  guidelines: string[];
  links?: LinkRef[];
}

export type SafetySection =
  | RatioGuardSection
  | AutonomyLadderSection
  | DataProtectionSection
  | SafetyHighlightSection
  | TrustPracticesSection
  | DataResidencySection
  | SubProcessorsSection
  | CertRoadmapSection
  | DpaRequestSection
  | DisclosureSection;
