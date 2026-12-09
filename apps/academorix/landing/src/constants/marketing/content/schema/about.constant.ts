/**
 * About-page sections — the company story told in brand patterns and the kit's spot
 * illustrations, never an empty picture box. Every word is content (Sanity `page-about`).
 */
import type { PictogramName } from "@academorix/brand/pictograms";

import type { LinkRef, SectionBase } from "./core.constant";

/** A brand illustration from `@academorix/brand/illustrations` (drawn inline, follows the theme). */
export type SpotName = "onboarding" | "attendance" | "payment" | "pennantWin" | "emptySchedule";

/** The story: why Academorix exists, beside one of the brand kit's spot illustrations. */
export interface AboutStorySection extends SectionBase {
  _type: "aboutStory";
  title: string;
  paragraphs: string[];
  illustration: SpotName;
  /** Short line under the illustration (a pull quote), optional. */
  quote?: string;
  /** Who says the pull quote, under it ("Why we build Academorix"). */
  caption?: string;
}

/** Three numbered beliefs on a brand pattern. */
export interface AboutBeliefsSection extends SectionBase {
  _type: "aboutBeliefs";
  items: { title: string; body: string; pictogram: PictogramName }[];
}

/**
 * Who we are, where we operate and how to reach us — three cards. `company` wording stays in
 * step with the legal pages and the footer's legal notice.
 */
export interface AboutCompanySection extends SectionBase {
  _type: "aboutCompany";
  company: {
    heading: string;
    paragraphs: string[];
    /** Label/value facts, e.g. "Company" → "Figentra Technologies FZ-LLC". */
    details: { label: string; value: string }[];
  };
  regions: {
    heading: string;
    body: string;
    /** Places, shown as chips. */
    places: string[];
    /** Languages the product is written in, shown as chips in their own script. */
    languages: string[];
    /**
     * Label/value facts drawn instead of the chips (2026-11 design), e.g. "Data" → "Stored in
     * the UAE" with the UAE flag.
     */
    details?: { label: string; value: string; flag?: "AE" | "SA" | "QA" | "IT" | "FI" }[];
  };
  contact: {
    heading: string;
    body: string;
    items: { label: string; email: string }[];
    /** A quiet link under the addresses ("All the ways to reach us" → /contact). */
    link?: LinkRef;
  };
}

export type AboutSection = AboutStorySection | AboutBeliefsSection | AboutCompanySection;
