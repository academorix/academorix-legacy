/**
 * Pricing-page sections. Owned by the pricing work stream.
 *
 * Money is integer minor units per currency, authored per region in the content — never
 * FX-converted at runtime. Prices and claims are content, marked `// TODO confirm with owner`
 * where they are authored (`docs/pricing.ts`).
 *
 * The plans section is the page's source of truth for regions and plans; the estimator,
 * comparison and add-on sections reference plans and add-ons by id (Sanity references later).
 */
import type { PictogramName } from "@academorix/brand/pictograms";

import type { LinkRef, SectionBase } from "./core";

/** Currencies the pricing page is authored in. */
export type PricingCurrency = "AED" | "SAR" | "USD";

/** A monthly amount per currency, in integer minor units (fils, halalas, cents). */
export type PriceTable = Record<PricingCurrency, number>;

export interface PricingRegion {
  currency: PricingCurrency;
  /** Switch label, e.g. "AED". */
  label: string;
  /** Region name, e.g. "United Arab Emirates". */
  region: string;
  /** Tax line shown with prices, e.g. "Prices exclude UAE VAT at 5%." */
  taxNote: string;
}

export interface PricingPlan {
  /** Stable id: used in `/demo?plan=<id>` and referenced by other sections. */
  id: string;
  name: string;
  forWho: string;
  /** Per month, billed monthly. `null` = priced with the academy. */
  monthly: PriceTable | null;
  /** One-line limits summary, e.g. "1 branch · up to 150 athletes". */
  limits: string;
  /** Upper athlete bound used by the estimator; `null` = no limit. */
  maxAthletes: number | null;
  /** Branches included in the price; more are billed as the extra-branch add-on. `null` = unlimited. */
  includedBranches: number | null;
  /** What's included, short phrases. */
  features: string[];
  cta: LinkRef;
  /** The one "Most popular" plan: its CTA is the page's one volt action. */
  featured?: boolean;
  /** Badge on the featured plan, e.g. "Most popular". */
  badge?: string;
}

export interface PricingPlansSection extends SectionBase {
  _type: "pricingPlans";
  /** Render the title as the page `h1` (the plans section opens the page). */
  isPageHeading?: boolean;
  /** Annual billing charges this many months for twelve (10 → "Save 2 months"). */
  annualMonthsCharged: number;
  regions: PricingRegion[];
  plans: PricingPlan[];
  /** Short lines under the cards, e.g. "No setup fee". */
  assurances?: string[];
  note?: string;
}

export interface PricingEstimatorSection extends SectionBase {
  _type: "pricingEstimator";
  athletes: { label: string; min: number; max: number; step: number; initial: number };
  branches: { label: string; min: number; max: number; step: number; initial: number };
  /** Add-on id (in the page's `pricingAddOns`) that prices branches beyond a plan's allowance. */
  extraBranchAddOn: string;
  /** Honesty note, always shown with the result. */
  note: string;
  /** Shown when the size is beyond every priced plan. */
  overLimit: { title: string; body: string; cta: LinkRef };
  cta?: LinkRef;
}

/** A comparison cell: a verdict (icon + word) or a limit as text. */
export type PricingCell = "yes" | "no" | { text: string };

export interface PricingComparisonSection extends SectionBase {
  _type: "pricingComparison";
  /** Plan ids, in column order (from the page's `pricingPlans`). */
  planIds: string[];
  groups: {
    module: string;
    pictogram?: PictogramName;
    rows: { feature: string; values: PricingCell[] }[];
  }[];
  note?: string;
}

export interface PricingAddOn {
  id: string;
  name: string;
  body: string;
  /** Per `unit`, integer minor units. `null` = not priced (e.g. coming soon). */
  price: PriceTable | null;
  /** e.g. "per branch / month". */
  unit?: string;
  badge?: string;
  pictogram?: PictogramName;
}

export interface PricingAddOnsSection extends SectionBase {
  _type: "pricingAddOns";
  items: PricingAddOn[];
  note?: string;
}

export interface PricingEnterpriseSection extends SectionBase {
  _type: "pricingEnterprise";
  title: string;
  body: string;
  points: string[];
  cta: LinkRef;
  pictogram?: PictogramName;
}

export type PricingSection =
  | PricingPlansSection
  | PricingEstimatorSection
  | PricingComparisonSection
  | PricingAddOnsSection
  | PricingEnterpriseSection;
