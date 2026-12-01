/**
 * Solution-page sections (roles and organisation types), owned by the solutions work
 * stream. Every field is plain data; mockups are coded components picked by a string key
 * (`SolutionMockupKey`), so the Sanity schema is a string list, never an image.
 *
 * Core sections used on solution pages alongside these: `stats` (with its honesty note),
 * `faq` (`structuredData: true`) and `cta`.
 */
import type { PictogramName } from "@academorix/brand/pictograms";

import type { Cta, LinkRef, SectionBase } from "./core.constant";
import type { IconKey } from "./icons.constant";
import type { ProductShot } from "./land.constant";

/**
 * Coded product mockups a job can show. One key per mockup, and each key is used on exactly
 * one page, so no two solution pages share a picture.
 */
export type SolutionMockupKey =
  // Academy owners
  | "arrearsBoard"
  | "branchCapacity"
  | "staffAccess"
  // Coaches
  | "offlineRegister"
  | "assessmentEntry"
  | "sessionPlan"
  // Families
  | "familyWeek"
  | "pickupCode"
  | "familyWallet"
  // Athletes
  | "progressCard"
  | "goals"
  | "streaks"
  // Sports academies
  | "multiBranch"
  | "pathway"
  | "trialsFunnel"
  // Clubs
  | "squadsFixtures"
  | "clubMembership"
  | "teamManagers"
  // Schools
  | "termTimetable"
  | "schoolInvoice"
  | "coachCover"
  // Swim schools
  | "laneSets"
  | "pbTimes"
  | "levelBadges"
  // Multi-sport centres
  | "sportProgrammes"
  | "venueClash"
  | "familyBundle"
  // Gyms & activity centres
  | "classTimetable"
  | "capacityWaitlist"
  | "passes";

/** Night hero for a solution page: persona pictogram card with at-a-glance lines. */
export interface SolutionHeroSection extends SectionBase {
  _type: "solutionHero";
  title: string;
  body: string;
  /** At most one `primary` (volt) action — "Book a demo". */
  ctas: Cta[];
  pictogram: PictogramName;
  /** Label on the pictogram card, e.g. "For coaches". */
  cardLabel: string;
  /** Three or four short lines on the card: what this persona gets. */
  highlights: { icon: IconKey; text: string }[];
  /** Small print under the actions, e.g. "Free for families". */
  note?: string;
  /**
   * The screen this person works in (2026-11 design): drawn in its frame on the far side, in
   * place of the pictogram card, with its caption under it.
   */
  shot?: ProductShot;
}

/** Before → after pairs: each pain sits beside the outcome that replaces it. */
export interface PainOutcomeSection extends SectionBase {
  _type: "painOutcome";
  /** Column headings, e.g. "Today" / "With Academorix". */
  beforeLabel: string;
  afterLabel: string;
  pairs: { pain: string; outcome: string }[];
}

/** The persona's top jobs, each beside a coded product mockup. */
export interface JobsSection extends SectionBase {
  _type: "jobs";
  items: {
    title: string;
    body: string;
    bullets: string[];
    mockup: SolutionMockupKey;
    /** Accessible description of the mockup (it is an illustration). */
    mockupLabel: string;
    /** Optional badge, e.g. "New". */
    badge?: string;
  }[];
}

/** Numbered getting-started steps (e.g. the family invitation flow). */
export interface SolutionStepsSection extends SectionBase {
  _type: "solutionSteps";
  items: { title: string; body: string }[];
  note?: string;
}

/** Organisation pages: how buying, billing and compliance work for this kind of customer. */
export interface ProcurementSection extends SectionBase {
  _type: "procurement";
  items: { title: string; body: string; icon: IconKey }[];
  /**
   * Checklist shown beside the cards: what to have ready, with an optional line of small print and
   * a link under it (2026-11 design: "Plans differ by size …", "See pricing").
   */
  checklist?: { heading: string; items: string[]; note?: string; link?: LinkRef };
}

/** Organisation pages: the integrations that work today. */
export interface SolutionIntegrationsSection extends SectionBase {
  _type: "solutionIntegrations";
  items: { name: string; body: string; icon: IconKey; status: "live" }[];
  note?: string;
}

/** `/solutions` index: a grid of every solution document of one kind (roles or organisations). */
export interface SolutionIndexSection extends SectionBase {
  _type: "solutionIndex";
  title: string;
  kind: "role" | "organisation";
  /** Large cards (the roles grid); the organisations grid uses the compact size. */
  large?: boolean;
  /** Visible "more" label on each card (the whole card is the link). */
  exploreLabel: string;
  /** A small label over the cards ("By role"), under the section's head. */
  label?: string;
  /** Draw the title as a small label and sit close under the section before (home's second grid). */
  compact?: boolean;
  /**
   * Which solution pages, in this order, with a short line, the link's words and a status chip
   * for each. A page with no document is left out; pages not listed follow in their own order.
   */
  cards?: {
    slug: string;
    line?: string;
    linkLabel?: string;
    status?: "beta" | "coming";
  }[];
}

export type SolutionSection =
  | SolutionIndexSection
  | SolutionHeroSection
  | PainOutcomeSection
  | JobsSection
  | SolutionStepsSection
  | ProcurementSection
  | SolutionIntegrationsSection;
