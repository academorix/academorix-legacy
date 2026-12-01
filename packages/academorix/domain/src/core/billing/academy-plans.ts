/*
 * Academorix plans — what an ACADEMY pays Academorix (platform billing), not what a family pays
 * an academy (`MembershipPlan`, billing.ts).
 *
 * Owner decision 2026-10-03 (replacing the 2026-09-29 pricing): there is no Free plan. Every
 * new academy starts a 15-day trial with Pro features and no card. After the trial ends the
 * academy is READ-ONLY — every read works, every write is refused with `failed_precondition` and an
 * upgrade reason — until a plan is chosen; expiry never converts to a paid plan. The notices (7 and
 * 1 days before the end, the end, then +30, +60, +83, +89) and what happens after the end (export
 * days 1–30, archive 31–90, deletion by day 90 once `legal.endOfService.from` is set) are Legal
 * v2.2 T11 / T09, in end-of-service.ts. Prices are per month in AED; yearly billing charges ten
 * months for twelve.
 *
 * The limits here are the rules; the backend enforces them where athletes, branches and staff
 * logins are created (tenancy / people / iam).
 */

import { money, type Money } from "./billing";

export type AcademyPlanId = "starter" | "pro" | "business" | "enterprise";

export const ACADEMY_PLAN_IDS: readonly AcademyPlanId[] = [
  "starter",
  "pro",
  "business",
  "enterprise",
];

/** The plans an academy can choose in the console; Enterprise is sold through "Contact sales". */
export const SELF_SERVE_PLANS: readonly AcademyPlanId[] = ["starter", "pro", "business"];

/** The plan landing pages highlight as "most popular". */
export const MOST_POPULAR_PLAN: AcademyPlanId = "pro";

// ── Trial ───────────────────────────────────────────────────────────────────────────────────

/** Length of the free trial every new academy starts with. The one place this number lives. */
export const TRIAL_DAYS = 15;

/** The plan whose features and limits a trial runs on. */
export const TRIAL_PLAN: AcademyPlanId = "pro";

/**
 * Where an academy stands with its plan.
 *   trialing  — inside the 15-day trial (Pro features and limits).
 *   active    — a plan has been chosen.
 *   read_only — the trial ended without a plan: reads work, writes are refused.
 */
export type AcademyPlanStatus = "trialing" | "active" | "read_only";

export const ACADEMY_PLAN_STATUSES: readonly AcademyPlanStatus[] = [
  "trialing",
  "active",
  "read_only",
];

export function isAcademyPlanStatus(v: unknown): v is AcademyPlanStatus {
  return typeof v === "string" && (ACADEMY_PLAN_STATUSES as readonly string[]).includes(v);
}

const DAY_MS = 86_400_000;

/** When a trial started at `startedAt` ends; `days` is the code's unless billing's catalogue says otherwise. */
export function trialEndsAt(startedAt: Date, days: number = TRIAL_DAYS): Date {
  return new Date(startedAt.getTime() + days * DAY_MS);
}

/**
 * The status that applies at `now`: a stored `trialing` whose end has passed is `read_only`
 * (the sweep that writes it back may not have run yet; the clock wins).
 */
export function effectivePlanStatus(
  stored: AcademyPlanStatus,
  trialEnd: Date | null,
  now: Date,
): AcademyPlanStatus {
  if (stored === "trialing" && trialEnd && now.getTime() >= trialEnd.getTime()) return "read_only";
  return stored;
}

/** Whole days left in a trial (rounded up; 0 once it has ended). */
export function trialDaysLeft(trialEnd: Date, now: Date): number {
  return Math.max(0, Math.ceil((trialEnd.getTime() - now.getTime()) / DAY_MS));
}

/** The trial day `now` falls on (1 = the day it started). */
export function trialDay(startedAt: Date, now: Date): number {
  return Math.floor((now.getTime() - startedAt.getTime()) / DAY_MS) + 1;
}

/** Reason attached to every write refused because the academy is read-only. */
export const READ_ONLY_REASON = "Choose a plan to keep working";

/**
 * A read-only refusal is `failed_precondition` whose details carry one field error with this
 * `field` (message `read_only`), so every surface can show the "Choose a plan" prompt.
 */
export const PLAN_STATUS_FIELD = "plan_status";

/** Reason attached to every call refused because a platform operator suspended the academy. */
export const SUSPENDED_REASON = "This academy is suspended — contact support";

/**
 * A suspension refusal is `failed_precondition` whose details carry one field error with this
 * `field` (message `academy_suspended`), so every surface can show the "Suspended" screen.
 */
export const TENANT_STATUS_FIELD = "tenant_status";

// ── Catalogue ───────────────────────────────────────────────────────────────────────────────

export interface AcademyPlanLimits {
  /** Athletes included; `null` = unlimited. */
  athletes: number | null;
  /**
   * Whether `athletes` is a hard stop or an allowance billed per extra athlete above it. Every
   * paid plan bills extras; a trial stops at its allowance (there is nothing to bill yet).
   */
  athletesHardCap: boolean;
  /** Branches (venues); `null` = unlimited. */
  branches: number | null;
  /** People who can sign in to the console (the owner counts); `null` = unlimited. */
  staffLogins: number | null;
}

/** Billing currency of the platform price list. */
export const ACADEMY_PLAN_CURRENCY = "AED";

/** Months charged for a year on yearly billing ("2 months free"). */
export const ANNUAL_MONTHS_CHARGED = 10;

/**
 * Features a plan includes or not (row 20.40). A service gates one with `assertPlanFeature`
 * (services/platform/service-kit/plan-limits.ts); the flag catalogue's `academyBranding.plans` reads the same list,
 * and the pricing page's feature lines say the same (apps/academorix/landing pricing document).
 *   academyBranding — the academy's crest and colours in the apps and emails (every plan).
 *   customDomains   — the academy's own domain for its console / sign-up (included in Business
 *                     and Enterprise; on Starter and Pro it is the AED 29 `own_domain` add-on,
 *                     `pricing-catalogue.ts`, which opens it while it runs in `tenant_add_ons`;
 *                     owner 15 Nov item 7, ACA-750).
 */
export type PlanFeatureKey = "academyBranding" | "customDomains";

export const PLAN_FEATURE_KEYS: readonly PlanFeatureKey[] = ["academyBranding", "customDomains"];

const GB = 1024 ** 3;

export interface AcademyPlanDefinition {
  id: AcademyPlanId;
  name: string;
  limits: AcademyPlanLimits;
  /** Monthly price in fils (AED minor units). For Enterprise, the "from" price. */
  monthlyPriceMinor: number;
  /** True when the price is a starting point agreed with sales (Enterprise). */
  priceFrom: boolean;
  /**
   * Academorix Pay's application fee on each card payment, in basis points (150 = 1.5 %). The
   * pricing page and the charge both read this. Enterprise lists 0.5 % (D23); a contract may agree
   * less, never below `PAY_FEE_CONTRACT_FLOOR_BPS`.
   */
  payFeeBps: number;
  /**
   * AI credits included each calendar month (one credit = one assistant answer, the unit
   * `platform/ai` meters); `null` = unlimited. Row 20.32 — defaults until the owner prices them.
   */
  aiCreditsPerMonth: number | null;
  /** Features the plan includes (`PlanFeatureKey`). */
  features: readonly PlanFeatureKey[];
  /**
   * File storage included, in bytes (GB = 1,073,741,824 bytes, D6); `null` = unlimited. Uploads
   * past it are refused on the self-serve plans until storage overage is billed (D6, D28 stage
   * 2); Enterprise is never refused (`storageRefusalBytes`).
   */
  storageBytes: number | null;
  /**
   * The SEND CEILING per calendar month, per channel (SMS units / WhatsApp messages), on
   * Academorix's managed senders; an academy's own (BYO) account is never limited. `null` =
   * unlimited. Not the included allowance: D3's allowances (SMS 25 / 50 / 100 / 200, WhatsApp
   * 300 / 600 / 1,000 / 2,500) live in `pricing-catalogue.ts` and are billed past by overage
   * once the usage ledger exists (D28). Until then this 1,000 guard stays so nothing is sent
   * unbilled without bound, and lowering it to the allowance would skip family messages.
   */
  managedMessagesPerMonth: number | null;
  /**
   * The organization side of the plan (row 2.72, owner decision 8.13, 2026-10-18): one
   * subscription per organization; the plan's athlete / branch / staff limits apply across all its
   * academies, `academies` is how many academies the subscription includes (`null` = unlimited),
   * and every academy or branch past the allowance is an add-on seat billed per month at
   * `addOnMonthlyMinor` (fils). `null` = not sold on this plan: an extra academy needs Pro or
   * higher (G3); Enterprise agrees both in the Order Form. Prices: D-pack table 2.4 (2026-11-15).
   */
  organization: {
    academies: number | null;
    addOnMonthlyMinor: { academy: number | null; branch: number | null } | null;
  };
}

export const ACADEMY_PLANS: Readonly<Record<AcademyPlanId, AcademyPlanDefinition>> = {
  // Owner decisions D1–D29, 2026-11-15 (pricing-final.md): Business AED 1,099 (D1), Enterprise
  // from AED 3,299 with 2,000 athletes and 5 academies (D2), staff logins 5 / 15 (D24), own
  // domain from Pro (29 a month on Starter, an add-on), Enterprise Pay fee 0.5 % (D23), storage
  // 20 / 100 / 200 / 500 GB (D6). Allowances, add-ons and usage prices: `pricing-catalogue.ts`.
  starter: {
    id: "starter",
    name: "Starter",
    limits: { athletes: 50, athletesHardCap: false, branches: 1, staffLogins: 5 },
    monthlyPriceMinor: 24_900,
    priceFrom: false,
    payFeeBps: 150,
    aiCreditsPerMonth: 100,
    features: ["academyBranding"],
    storageBytes: 20 * GB,
    managedMessagesPerMonth: 1_000,
    organization: { academies: 1, addOnMonthlyMinor: { academy: null, branch: 9_900 } },
  },
  pro: {
    id: "pro",
    name: "Pro",
    limits: { athletes: 200, athletesHardCap: false, branches: 2, staffLogins: 15 },
    monthlyPriceMinor: 44_900,
    priceFrom: false,
    payFeeBps: 100,
    aiCreditsPerMonth: 500,
    features: ["academyBranding"],
    storageBytes: 100 * GB,
    managedMessagesPerMonth: 1_000,
    organization: { academies: 1, addOnMonthlyMinor: { academy: 34_900, branch: 9_900 } },
  },
  business: {
    id: "business",
    name: "Business",
    limits: { athletes: 750, athletesHardCap: false, branches: 5, staffLogins: null },
    monthlyPriceMinor: 109_900,
    priceFrom: false,
    payFeeBps: 75,
    aiCreditsPerMonth: 2_000,
    features: ["academyBranding", "customDomains"],
    storageBytes: 200 * GB,
    managedMessagesPerMonth: 1_000,
    organization: { academies: 3, addOnMonthlyMinor: { academy: 32_900, branch: 7_900 } },
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    limits: { athletes: 2_000, athletesHardCap: false, branches: null, staffLogins: null },
    monthlyPriceMinor: 329_900,
    priceFrom: true,
    payFeeBps: 50,
    aiCreditsPerMonth: null,
    features: ["academyBranding", "customDomains"],
    storageBytes: 500 * GB,
    managedMessagesPerMonth: 1_000,
    // More academies than 5 are agreed in the Order Form; branches are unlimited.
    organization: { academies: 5, addOnMonthlyMinor: null },
  },
};

/**
 * The lowest Academorix Pay fee an Enterprise contract may agree (D23: 0.5 % list, 0.4 % floor).
 */
export const PAY_FEE_CONTRACT_FLOOR_BPS = 40;

/**
 * The Academorix Pay fee (bps) for an academy in `plan` with `status`: a trial pays Pro's rate;
 * a read-only or unknown plan, or no plan record, pays Starter's.
 */
export function payFeeBpsFor(plan: string | null, status: string | null): number {
  if (status === "trialing") return ACADEMY_PLANS[TRIAL_PLAN].payFeeBps;
  if (status === "read_only" || !isAcademyPlanId(plan)) return ACADEMY_PLANS.starter.payFeeBps;
  return ACADEMY_PLANS[plan].payFeeBps;
}

/** The monthly price of a plan. */
export function academyPlanMonthlyPrice(plan: AcademyPlanId): Money {
  return money(ACADEMY_PLANS[plan].monthlyPriceMinor, ACADEMY_PLAN_CURRENCY);
}

/**
 * The per-month price on yearly billing: ten months spread over twelve, rounded down to a
 * whole dirham (AED 249 → AED 207 a month, billed AED 2,484 a year).
 */
export function academyPlanAnnualMonthlyPrice(plan: AcademyPlanId): Money {
  const exact = Math.floor((ACADEMY_PLANS[plan].monthlyPriceMinor * ANNUAL_MONTHS_CHARGED) / 12);
  return money(Math.floor(exact / 100) * 100, ACADEMY_PLAN_CURRENCY);
}

// ── Subscription billing (Stripe Billing on the platform account) ───────────────────────────

export type BillingInterval = "month" | "year";

export const BILLING_INTERVALS: readonly BillingInterval[] = ["month", "year"];

export function isBillingInterval(v: unknown): v is BillingInterval {
  return v === "month" || v === "year";
}

/** What one billing period of a plan costs, in fils: a month, or twelve annual months. */
export function academyPlanPeriodPriceMinor(
  plan: AcademyPlanId,
  interval: BillingInterval,
): number {
  return interval === "month"
    ? ACADEMY_PLANS[plan].monthlyPriceMinor
    : academyPlanAnnualMonthlyPrice(plan).amountMinor * 12;
}

/**
 * A plan change that costs more per month is an upgrade: it is invoiced (prorated) at once;
 * a downgrade's proration is credited on the next invoice.
 */
export function isPlanUpgrade(
  from: { plan: AcademyPlanId; interval: BillingInterval },
  to: { plan: AcademyPlanId; interval: BillingInterval },
): boolean {
  const perMonth = (x: typeof from) =>
    academyPlanPeriodPriceMinor(x.plan, x.interval) / (x.interval === "month" ? 1 : 12);
  return perMonth(to) > perMonth(from);
}

/**
 * The academy's plan status a Stripe subscription status implies (dunning → tenant status):
 * paying or in Stripe's trial → active; past_due → unchanged (Stripe is retrying; the console
 * warns); unpaid / canceled / expired / paused → read_only; incomplete → unchanged (checkout
 * not finished).
 */
export function planStatusForSubscription(stripeStatus: string): AcademyPlanStatus | null {
  if (stripeStatus === "active" || stripeStatus === "trialing") return "active";
  if (["unpaid", "canceled", "incomplete_expired", "paused"].includes(stripeStatus))
    return "read_only";
  return null;
}

export function isAcademyPlanId(v: unknown): v is AcademyPlanId {
  return typeof v === "string" && (ACADEMY_PLAN_IDS as readonly string[]).includes(v);
}

export function isSelfServePlan(v: unknown): v is AcademyPlanId {
  return isAcademyPlanId(v) && SELF_SERVE_PLANS.includes(v);
}

/** The limits of a plan (an unknown id gets the trial's Pro limits). */
export function academyPlanLimits(plan: string): AcademyPlanLimits {
  return (isAcademyPlanId(plan) ? ACADEMY_PLANS[plan] : ACADEMY_PLANS[TRIAL_PLAN]).limits;
}

/** A plan's monthly AI credits (an unknown id or no plan gets the trial's Pro allowance). */
export function aiCreditAllowance(plan: string | null): number | null {
  return (isAcademyPlanId(plan) ? ACADEMY_PLANS[plan] : ACADEMY_PLANS[TRIAL_PLAN])
    .aiCreditsPerMonth;
}

// ── AI allowances: Sidekick credits and Video Analytics (owner decision 2026-11-12) ──────────
//
// Two separate allowances, like a chat product and its coding agent: Sidekick credits (the
// token-priced credits of ADR 0038, read only while `ai.credits.tokenPriced` is on; with it off
// `aiCreditsPerMonth` above — answers — still applies) and Video Analytics, metered in videos by
// the video service (`ai.video.allowance`). Each resets at 00:00 UTC on the 1st; nothing rolls
// over. A trial gets its own, smaller allowance (not Pro's). Enterprise is the contracted figure;
// an operator can raise either allowance for one academy (`ai.credits.contractAllowance`,
// `ai.video.contractAllowance`), never lower it below the plan's.

/**
 * Sidekick credits per month (one credit = US$0.01 of provider cost, ADR 0038). Owner decision
 * D3 (2026-11-15, replacing 2026-11-12's 500 / 1,000 / 3,000 / 10,000): Starter 500, Pro 1,000,
 * Business 2,000, Enterprise 6,000 (more by contract). Past it the AI pauses until the 1st (top-up
 * packs are used first); nothing is charged per credit, so there is no overage price (ACA-3005).
 */
export const AI_TOKEN_CREDITS_PER_MONTH: Readonly<Record<AcademyPlanId, number | null>> = {
  starter: 500,
  pro: 1_000,
  business: 2_000,
  enterprise: 6_000,
};

/**
 * The first price-book version whose allowances these tables are (M5, 2026-11-15). A
 * subscription pinned to an earlier version keeps that version's allowances (below) until it
 * changes plan (the change re-pins it) or the D1 job moves it; new subscriptions, trials and
 * academies without a live subscription get these.
 */
export const ALLOWANCES_FROM_VERSION = 4;

/** Sidekick credits per month on price-book versions 1–3 (owner decision 2026-11-12). */
export const AI_TOKEN_CREDITS_BEFORE_V4: Readonly<Record<AcademyPlanId, number>> = {
  starter: 500,
  pro: 1_000,
  business: 3_000,
  enterprise: 10_000,
};

/** Video Analytics videos per month on price-book versions 1–3 (owner decision 2026-11-12). */
export const VIDEO_ANALYSES_BEFORE_V4: Readonly<Record<AcademyPlanId, number>> = {
  starter: 1,
  pro: 2,
  business: 6,
  enterprise: 20,
};

/** True when a pinned price-book version predates these allowances (null = none pinned). */
const beforeV4 = (version: number | null | undefined): boolean =>
  typeof version === "number" && version < ALLOWANCES_FROM_VERSION;

/** Sidekick credits per month during the 15-day trial. */
export const AI_TRIAL_TOKEN_CREDITS = 300;

/**
 * Video Analytics videos per month. Owner decision D5 (2026-11-15) sells footage HOURS: 2 / 4 /
 * 8 / 24 a month (`pricing-catalogue.ts`). The pool still counts 120-minute videos, so the hours
 * are held here as videos (2 h = 1 video); metering in footage minutes with a 10-minute minimum
 * per job is the next step (D5, `footageMinutesFor`).
 */
export const VIDEO_ANALYSES_PER_MONTH: Readonly<Record<AcademyPlanId, number>> = {
  starter: 1,
  pro: 2,
  business: 4,
  enterprise: 12,
};

/** Video Analytics videos per month during the trial (2 footage hours). */
export const VIDEO_TRIAL_ANALYSES = 1;

/** Footage minutes one video covers (a full match with half-time); longer counts as more. */
export const VIDEO_MINUTES_PER_UNIT = 120;

/** The most footage one job may cover (24 hours), so a typo can't reserve a year of videos. */
export const MAX_VIDEO_MINUTES = 24 * 60;

/** Videos a piece of footage counts as: ceil(minutes / 120), at least 1. */
export function videoUnitsFor(minutes: number): number {
  const m = Math.max(1, Math.ceil(Number.isFinite(minutes) ? minutes : 1));
  return Math.ceil(m / VIDEO_MINUTES_PER_UNIT);
}

/** The highest contracted allowance an operator may set for one academy (either pool). */
export const MAX_CONTRACT_ALLOWANCE = 10_000_000;

/**
 * An operator's contract figure applied to a plan allowance: it only raises (a figure at or below
 * the plan's, 0, or a bad value leaves the plan's). `null` (no plan limit) stays null.
 */
export function withContractAllowance(
  planAllowance: number | null,
  contract: number,
): number | null {
  if (planAllowance === null) return null;
  if (!Number.isInteger(contract) || contract <= 0 || contract > MAX_CONTRACT_ALLOWANCE)
    return planAllowance;
  return Math.max(planAllowance, contract);
}

/**
 * A plan's Sidekick credits a month (token-priced). A trial (`status` "trialing") gets the
 * trial's 300. An unknown id or no plan record (sales-provisioned, or tenancy unreachable) gets
 * the `TRIAL_PLAN`'s (Pro's), as every other entitlement here does — never "no limit".
 */
export function aiTokenCreditAllowance(
  plan: string | null,
  status: string | null = null,
  pinnedVersion: number | null = null,
): number | null {
  if (status === "trialing") return AI_TRIAL_TOKEN_CREDITS;
  const id = isAcademyPlanId(plan) ? plan : TRIAL_PLAN;
  return beforeV4(pinnedVersion) ? AI_TOKEN_CREDITS_BEFORE_V4[id] : AI_TOKEN_CREDITS_PER_MONTH[id];
}

/**
 * A plan's Video Analytics videos a month (a trial: the trial's; unknown / no plan: Pro's). A
 * live subscription pinned before version 4 keeps that version's figure (M5).
 */
export function videoAnalysisAllowance(
  plan: string | null,
  status: string | null = null,
  pinnedVersion: number | null = null,
): number {
  if (status === "trialing") return VIDEO_TRIAL_ANALYSES;
  const id = isAcademyPlanId(plan) ? plan : TRIAL_PLAN;
  return beforeV4(pinnedVersion) ? VIDEO_ANALYSES_BEFORE_V4[id] : VIDEO_ANALYSES_PER_MONTH[id];
}

/** The plan whose entitlements apply: an unknown id or no plan record gets the trial's (Pro). */
const entitledPlan = (plan: string | null): AcademyPlanDefinition =>
  ACADEMY_PLANS[isAcademyPlanId(plan) ? plan : TRIAL_PLAN];

/** A plan's monthly managed-sender allowance per channel (unknown / no plan → the trial's). */
export function managedMessageAllowance(plan: string | null): number | null {
  return entitledPlan(plan).managedMessagesPerMonth;
}

/**
 * A plan's storage allowance in bytes. `null` plan = no plan record (sales-provisioned):
 * unlimited, as with the limits; an unknown id gets the trial's.
 */
export function storageAllowance(plan: string | null): number | null {
  return plan === null ? null : entitledPlan(plan).storageBytes;
}

/**
 * The storage size at which uploads are refused, or null when they never are. D6: storage is
 * never refused, past the allowance it is billed as overage. Until storage overage reaches the
 * invoice (D28 stage 2) the self-serve plans keep the stop at their (larger) allowance; Enterprise
 * is never refused (its overage is invoiced under the contract).
 */
export function storageRefusalBytes(plan: string | null): number | null {
  if (plan === "enterprise") return null;
  return storageAllowance(plan);
}

/**
 * Whether a plan includes a feature. `null` = no plan record (an academy we provisioned through
 * sales): everything is included, as with the limits. An unknown id gets the trial's (Pro).
 */
export function planHasFeature(plan: string | null, feature: PlanFeatureKey): boolean {
  return plan === null || entitledPlan(plan).features.includes(feature);
}

/** The plans that include a feature, cheapest first. */
export function plansWithFeature(feature: PlanFeatureKey): AcademyPlanId[] {
  return ACADEMY_PLAN_IDS.filter((id) => ACADEMY_PLANS[id].features.includes(feature));
}

/**
 * A feature refusal is `failed_precondition` whose details carry one field error with this
 * `field` (the feature key as `message`), so every surface can offer an upgrade prompt.
 */
export const PLAN_FEATURE_FIELD = "plan_feature";

const FEATURE_NOUN: Record<PlanFeatureKey, string> = {
  academyBranding: "Academy branding isn't",
  customDomains: "Custom domains aren't",
};

/**
 * The user-facing reason a plan does not include `feature` (naming the cheapest plan that
 * does), or null when it does. A trial runs on Pro's features.
 */
export function planFeatureFailure(plan: string | null, feature: PlanFeatureKey): string | null {
  if (planHasFeature(plan, feature)) return null;
  const from = plansWithFeature(feature)[0];
  const upgrade = from ? ` Upgrade to ${ACADEMY_PLANS[from].name} to use this.` : "";
  return `${FEATURE_NOUN[feature]} included in the ${entitledPlan(plan).name} plan.${upgrade}`;
}

export type PlanLimitKind = "athletes" | "branches" | "staffLogins";

/**
 * A plan-limit refusal is `failed_precondition` whose details carry one field error with this
 * `field` (and the limit kind as `message`), so every surface can offer an upgrade prompt.
 */
export const PLAN_LIMIT_FIELD = "plan_limit";

const NOUN: Record<PlanLimitKind, [one: string, many: string]> = {
  athletes: ["athlete", "athletes"],
  branches: ["branch", "branches"],
  staffLogins: ["staff login", "staff logins"],
};

/**
 * Whether adding `adding` more of `kind` fits the plan, given `used` today. Returns the
 * user-facing reason when it does not, or null when it fits. On a chosen plan, extra athletes
 * above the allowance are billed and never block; during the trial the allowance is a stop.
 */
export function planLimitFailure(
  plan: string,
  kind: PlanLimitKind,
  used: number,
  adding = 1,
  status: AcademyPlanStatus = "active",
): string | null {
  const def = isAcademyPlanId(plan) ? ACADEMY_PLANS[plan] : ACADEMY_PLANS[TRIAL_PLAN];
  const max = def.limits[kind];
  if (max === null) return null;
  const trial = status !== "active";
  if (kind === "athletes" && !def.limits.athletesHardCap && !trial) return null;
  if (used + adding <= max) return null;
  const [one, many] = NOUN[kind];
  const noun = max === 1 ? one : many;
  // ACA-2135: a founding academy's free months are a trial too, so the wording names no length.
  return trial
    ? `The free trial includes ${max} ${noun}. Choose a plan to add more.`
    : `The ${def.name} plan includes ${max} ${noun}. Upgrade to add more.`;
}
