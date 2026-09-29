/** Home-page and product-visualisation sections (interactive; rendered by client islands). */
import type { PictogramName } from "@academorix/brand/pictograms";

import type { Cta, LinkRef, SanityImageRef, SectionBase } from "./core";

export type PersonaKey = "owner" | "coach" | "parent" | "athlete";

export interface PersonaHeroSection extends SectionBase {
  _type: "personaHero";
  title: string;
  body: string;
  ctas: Cta[];
  bullets?: string[];
  personas: {
    key: PersonaKey;
    label: string;
    headline: string;
    points: string[];
    /** Which phone mockup to show. */
    phone: "coach" | "family" | "athlete" | "owner";
    /** Which console mockup to show. */
    console: "overview" | "schedule" | "finance" | "progress";
    href: string;
  }[];
}

export interface DayTimelineSection extends SectionBase {
  _type: "dayTimeline";
  steps: {
    key: string;
    time: string;
    title: string;
    body: string;
    who: string;
    pictogram: PictogramName;
  }[];
}

export interface SportSwitcherSection extends SectionBase {
  _type: "sportSwitcher";
  /** Sport slugs (registry keys + roadmap card previews) in switcher order. */
  sports: string[];
  link?: LinkRef;
}

export interface SportGridSection extends SectionBase {
  _type: "sportGrid";
  link?: LinkRef;
}

export interface AcademyChartsSection extends SectionBase {
  _type: "academyCharts";
  note: string;
}

export interface RoiCalculatorSection extends SectionBase {
  _type: "roiCalculator";
  defaults: { athletes: number; adminHours: number; overduePct: number; monthlyFee: number };
  /** Assumptions shown next to the result, so the maths is inspectable. */
  assumptions: {
    adminSavedPct: number;
    overdueRecoveredPct: number;
    hourlyCost: number;
    currency: string;
  };
  note: string;
}

export interface RtlDemoSection extends SectionBase {
  _type: "rtlDemo";
  points: string[];
}

/**
 * Logos of academies and clubs that use Academorix. Renders nothing until a logo is uploaded
 * with `permissionConfirmed` ticked — written permission from the club, never assumed.
 */
export interface TrustLogosSection extends SectionBase {
  _type: "trustLogos";
  logos?: {
    name: string;
    logo?: SanityImageRef;
    href?: string;
    /** The club gave written permission to show its name and logo. Required to render. */
    permissionConfirmed?: boolean;
  }[];
}

export type HomeSection =
  | TrustLogosSection
  | PersonaHeroSection
  | DayTimelineSection
  | SportSwitcherSection
  | SportGridSection
  | AcademyChartsSection
  | RoiCalculatorSection
  | RtlDemoSection;
