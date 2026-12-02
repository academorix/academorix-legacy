/**
 * Pricing-page sections. Owned by the pricing work stream.
 *
 * Money is integer minor units per currency, authored per region in the content — never
 * FX-converted at runtime. Prices are content, authored in `docs/pricing.ts` (owner decision
 * 2026-10-03: no Free plan; every academy starts with a 15-day free trial of Pro).
 *
 * The plans section is the page's source of truth for regions and plans (prices, limits,
 * overage, payment fee, storage); the estimator and comparison sections reference plans by id.
 */
import type { PictogramName } from "@academorix/brand/pictograms";

import type { LinkRef, SectionBase } from "./core.constant";
import type {
  PricingAddOnsLand,
  PricingComparePriceGroup,
  PricingEnterpriseCard,
  PricingEstimatorLand,
  PricingPlansLand,
} from "./land/pricing.constant";

/** Currencies the pricing page is always authored in. */
type CoreCurrency = "AED" | "SAR" | "USD";

/** Gulf currencies (rows 5.10 / 5.16): optional so a Studio table authored before them still loads. */
type GulfCurrency = "QAR" | "KWD" | "BHD" | "OMR";

/** Currencies the pricing page is authored in. */
export type PricingCurrency = CoreCurrency | GulfCurrency;

/**
 * An amount per currency, in integer minor units (fils, halalas, cents; 3-decimal dinars / rial):
 * 50 = USD 0.50. A missing amount displays the AED one (`priceIn`), never an FX conversion; the
 * loader replaces the plan cards' tables with the price book's (`src/constants/marketing/prices/plans.constant.ts`).
 */
export type PriceTable = Record<CoreCurrency, number> & Partial<Record<GulfCurrency, number>>;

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
  /** Stable id: used in `?plan=<id>` links and referenced by other sections. */
  id: string;
  name: string;
  forWho: string;
  /** Per month, billed monthly. `null` = priced with the academy (see `fromPrice`). */
  monthly: PriceTable | null;
  /**
   * Per month, billed yearly (the year is twelve of these). `null` = no self-serve yearly price
   * (a contract). Authored, not derived: yearly prices are rounded by the owner.
   */
  yearly: PriceTable | null;
  /** "From" price per month for a plan priced with the academy (Enterprise). */
  fromPrice?: PriceTable | null;
  /** One-line limits summary, e.g. "50 athletes · 1 branch · 5 staff logins". */
  limits: string;
  /** Athletes included in the price; more are billed at `overage`. `null` = unlimited. */
  includedAthletes: number | null;
  /** Most branches the plan allows; more needs a bigger plan. `null` = unlimited. */
  maxBranches: number | null;
  /** Staff logins included. `null` = unlimited. */
  staffLogins: number | null;
  /**
   * Price per extra athlete per month above `includedAthletes`. `null` = no extras: the
   * academy upgrades instead (ignored when athletes are unlimited).
   */
  overage: PriceTable | null;
  /** Online payment fee in basis points (150 = 1.5%). `null` = custom. */
  paymentFeeBps: number | null;
  /** File storage in GB. `null` = custom. */
  storageGb: number | null;
  /** What's included, short phrases. */
  features: string[];
  cta: LinkRef;
  /** The one recommended plan: its CTA is the page's one volt action. */
  featured?: boolean;
  /** Badge on the featured plan, e.g. "Recommended". */
  badge?: string;
}

export interface PricingPlansSection extends SectionBase {
  _type: "pricingPlans";
  /** Render the title as the page `h1` (the plans section opens the page). */
  isPageHeading?: boolean;
  /**
   * Yearly billing's saving in months, for the toggle's label (10 → "2 months free"). Prices
   * themselves come from each plan's `yearly`.
   */
  annualMonthsCharged: number;
  regions: PricingRegion[];
  plans: PricingPlan[];
  /** Short lines under the cards, e.g. "No setup fee". */
  assurances?: string[];
  note?: string;
  /**
   * The free trial as a slim band under the plan cards ("Not sure yet? 15 days of every Pro
   * feature, no card needed") with the trial sign-up.
   */
  trialBand?: TrialBand;
  /** The 2026-11 design's card rows, labels and founding callout (`./land/pricing.constant.ts`). */
  land?: PricingPlansLand;
}

/** The slim free-trial band under the plan cards (pricing page and home teaser). */
export interface TrialBand {
  title: string;
  body: string;
  cta: LinkRef;
}

export interface PricingEstimatorSection extends SectionBase {
  _type: "pricingEstimator";
  athletes: { label: string; min: number; max: number; step: number; initial: number };
  branches: { label: string; min: number; max: number; step: number; initial: number };
  /** Honesty note, always shown with the result. */
  note: string;
  /** Shown when the size is beyond every self-serve plan (more branches than any allows). */
  overLimit: { title: string; body: string; cta: LinkRef };
  cta?: LinkRef;
  /** The 2026-11 design: staff logins, the result's words, the trial link (`./land/pricing.constant.ts`). */
  land?: PricingEstimatorLand;
}

/** A comparison cell: a verdict (icon + word) or a limit as text. */
export type PricingCell = "yes" | "no" | { text: string };

export interface PricingComparisonSection extends SectionBase {
  _type: "pricingComparison";
  /** Plan ids, in column order (from the page's `pricingPlans`). */
  planIds: string[];
  /**
   * Title of the first group, generated from the plans' numbers (athletes, branches, staff
   * logins, extra athlete, payment fee, storage) so it follows the display currency. Omit to
   * leave it out.
   */
  limitsTitle?: string;
  limitsPictogram?: PictogramName;
  groups: {
    module: string;
    pictogram?: PictogramName;
    rows: { feature: string; values: PricingCell[] }[];
  }[];
  note?: string;
  /** A first group with each plan's price in the visitor's currency (`./land/pricing.constant.ts`). */
  priceGroup?: PricingComparePriceGroup;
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
  /** The 2026-11 design's icons, status, facts and order (`./land/pricing.constant.ts`). */
  land?: PricingAddOnsLand;
}

export interface PricingEnterpriseSection extends SectionBase {
  _type: "pricingEnterprise";
  title: string;
  body: string;
  points: string[];
  cta: LinkRef;
  pictogram?: PictogramName;
  /** The Enterprise card beside the words (`./land/pricing.constant.ts`). */
  card?: PricingEnterpriseCard;
}

export type PricingSection =
  | PricingPlansSection
  | PricingEstimatorSection
  | PricingComparisonSection
  | PricingAddOnsSection
  | PricingEnterpriseSection;
