/*
 * The Academorix pricing catalogue, seed version 1 — what an ACADEMY pays Academorix beyond the
 * plan price: capacity, monthly allowances, add-ons (the Apps marketplace), usage prices, packs,
 * the trial, Enterprise terms and the governance rules that keep upgrading the better deal.
 *
 * Owner decisions D1–D29, accepted 2026-11-15, each on its recommended answer (pricing pack
 * `pricing-final.md` §2–§4, §9). Plan prices per market live in the price books
 * (`price-books.ts`, version 4); plan capacity and the limits services enforce live in
 * `ACADEMY_PLANS` (`academy-plans.ts`). This module restates the plan price in AED / SAR / USD
 * and its tests check the three agree.
 *
 * Pure data and pure functions, shared by services, the console, Ops and tests. It is the seed
 * and pinned fallback of the catalogue `services/pay/billing` will own (D28); a published
 * version is never edited — a price change is a new version with an effective date.
 *
 * Money is integer minor units per currency (fils, halalas, cents), authored, never converted at
 * run time. SAR uses the AED digits for plans, add-ons and packs (D11); SAR message prices come
 * from the KSA cost. USD = AED ÷ 3.6725 × 1.0298, flat prices up to the dollar, unit prices up to
 * the cent (R10, D12). Prices exclude VAT; VAT is added where the law requires it (the VAT ruling,
 * owner 29 Nov 2026, ACA-2812).
 */

import {
  ACADEMY_PLANS,
  ACADEMY_PLAN_IDS,
  AI_TOKEN_CREDITS_PER_MONTH,
  AI_TRIAL_TOKEN_CREDITS,
  ANNUAL_MONTHS_CHARGED,
  TRIAL_DAYS,
  TRIAL_PLAN,
  VIDEO_ANALYSES_PER_MONTH,
  VIDEO_MINUTES_PER_UNIT,
  type AcademyPlanId,
  type BillingInterval,
} from "./academy-plans";
import { FOUNDING_OFFER_DEFAULTS, FOUNDING_OFFER_KEY, type FoundingOffer } from "./founding-offers";

/** The catalogue version this seed is. */
export const PRICING_CATALOGUE_VERSION = 1;

/** The day the owner accepted D1–D29. */
export const PRICING_DECIDED_ON = "2026-11-15";

export type CatalogueCurrency = "AED" | "SAR" | "USD";

export const CATALOGUE_CURRENCIES: readonly CatalogueCurrency[] = ["AED", "SAR", "USD"];

/** One amount per catalogue currency, integer minor units. */
export type Prices = Readonly<Record<CatalogueCurrency, number>>;

const px = (AED: number, SAR: number, USD: number): Prices => ({ AED, SAR, USD });

/** AED digits for SAR too (D11). */
const same = (aed: number, usd: number): Prices => px(aed, aed, usd);

// ── Meters ──────────────────────────────────────────────────────────────────────────────────

export type MeterKey =
  | "athletes.active"
  | "ai.credits"
  | "storage.gb_month"
  | "video.footage_minutes"
  | "sms.segments.ae"
  | "sms.segments.sa"
  | "whatsapp.utility.ae"
  | "whatsapp.utility.sa"
  | "whatsapp.authentication.ae"
  | "whatsapp.authentication.sa"
  | "whatsapp.service.ae"
  | "whatsapp.service.sa"
  | "whatsapp.marketing"
  | "email.bulk"
  | "stream.minutes_delivered"
  | "stream.minutes_stored"
  | "api.requests"
  | "checks.identity"
  | "checks.background"
  | "wearables.connected_athletes"
  | "payroll.employees";

/** What an allowance is counted in. SMS and WhatsApp share one allowance across their meters. */
export type AllowanceKey =
  | "ai.credits"
  | "storage.gb_month"
  | "video.footage_minutes"
  | "sms"
  | "whatsapp"
  | "email.bulk"
  | "stream.minutes_stored"
  | "stream.minutes_delivered"
  | "api.requests";

/** The margin rule a price was set by (pricing-final.md §1 item 7). */
export type PriceRule = "R1" | "R2" | "R2b" | "R3" | "R4" | "R5";

export interface MeterDefinition {
  key: MeterKey;
  /** What one unit is, in words. */
  unit: string;
  /** How many units `overage` prices (1 credit, 1,000 emails, 60 footage minutes …). */
  per: number;
  rounding: "ceil_unit" | "ceil_minute_min10" | "ceil_gb";
  aggregation: "sum" | "daily_average" | "peak";
  /** The Stripe Meter (D8): event name, how Stripe aggregates, and when we send it (§7.2). */
  stripe: { eventName: string; formula: "sum" | "last"; sentAt: "daily" | "period_close" };
  /** The shared allowance it draws from, and how much one unit counts there (‰; KSA SMS 1,650). */
  allowance: AllowanceKey | null;
  weightPermille: number;
  /** Price per `per` units past the allowance; null = priced per plan (athletes, payroll, wearables). */
  overage: Prices | null;
  rule: PriceRule;
  /** A named exception to the rule, shown in Ops, never passed silently. */
  exception?: { name: string; reason: string };
  /** Never billed when a safeguarding rule requires it (D10: identity checks). */
  freeWhenRequired?: boolean;
}

const meter = (
  key: MeterKey,
  unit: string,
  per: number,
  overage: Prices | null,
  opts: Partial<Omit<MeterDefinition, "key" | "unit" | "per" | "overage">> = {},
): MeterDefinition => ({
  key,
  unit,
  per,
  overage,
  rounding: "ceil_unit",
  aggregation: "sum",
  stripe: { eventName: `ax_${key.replaceAll(".", "_")}`, formula: "sum", sentAt: "daily" },
  allowance: null,
  weightPermille: 1_000,
  rule: "R4",
  ...opts,
});

const PERIOD_CLOSE = (key: string) => ({
  eventName: `ax_${key.replaceAll(".", "_")}`,
  formula: "last" as const,
  sentAt: "period_close" as const,
});

/** Usage prices, table 2.2 (D3, D5, D6, D9, D10). */
export const METERS: Readonly<Record<MeterKey, MeterDefinition>> = {
  "athletes.active": meter("athletes.active", "athlete-month above the cap × 1.05", 1, null, {
    aggregation: "peak",
    stripe: PERIOD_CLOSE("athletes.active"),
    rule: "R2",
  }),
  "ai.credits": meter(
    "ai.credits",
    "Sidekick credit (US$0.01 of provider cost)",
    1,
    px(10, 11, 3),
    {
      allowance: "ai.credits",
      rule: "R5",
    },
  ),
  "storage.gb_month": meter("storage.gb_month", "GB-month (daily average)", 1, px(60, 64, 17), {
    rounding: "ceil_gb",
    aggregation: "daily_average",
    stripe: PERIOD_CLOSE("storage.gb_month"),
    allowance: "storage.gb_month",
  }),
  // Priced per footage hour (AED 29), metered in minutes: per job rounded up, 10-minute minimum.
  "video.footage_minutes": meter(
    "video.footage_minutes",
    "minute of input footage",
    60,
    px(2_900, 3_050, 814),
    { rounding: "ceil_minute_min10", allowance: "video.footage_minutes" },
  ),
  "sms.segments.ae": meter("sms.segments.ae", "SMS segment to a UAE number", 1, px(82, 87, 23), {
    allowance: "sms",
  }),
  // KSA segments count 1.65 UAE segments in the shared allowance (0.721 ÷ 0.437).
  "sms.segments.sa": meter("sms.segments.sa", "SMS segment to a KSA number", 1, px(135, 145, 38), {
    allowance: "sms",
    weightPermille: 1_650,
  }),
  "whatsapp.utility.ae": meter(
    "whatsapp.utility.ae",
    "WhatsApp utility message, UAE",
    1,
    px(12, 13, 4),
    {
      allowance: "whatsapp",
    },
  ),
  "whatsapp.utility.sa": meter(
    "whatsapp.utility.sa",
    "WhatsApp utility message, KSA",
    1,
    px(8, 9, 3),
    {
      allowance: "whatsapp",
    },
  ),
  "whatsapp.authentication.ae": meter(
    "whatsapp.authentication.ae",
    "WhatsApp authentication message, UAE",
    1,
    px(12, 13, 4),
    { allowance: "whatsapp" },
  ),
  "whatsapp.authentication.sa": meter(
    "whatsapp.authentication.sa",
    "WhatsApp authentication message, KSA",
    1,
    px(8, 9, 3),
    { allowance: "whatsapp" },
  ),
  "whatsapp.service.ae": meter(
    "whatsapp.service.ae",
    "WhatsApp service reply, UAE",
    1,
    px(12, 13, 4),
    {
      allowance: "whatsapp",
    },
  ),
  "whatsapp.service.sa": meter(
    "whatsapp.service.sa",
    "WhatsApp service reply, KSA",
    1,
    px(8, 9, 3),
    {
      allowance: "whatsapp",
    },
  ),
  // Opted-in adults only; billed from the first message (never in an allowance).
  "whatsapp.marketing": meter(
    "whatsapp.marketing",
    "WhatsApp marketing message",
    1,
    px(40, 43, 12),
  ),
  "email.bulk": meter("email.bulk", "bulk or marketing email", 1_000, px(650, 684, 183), {
    allowance: "email.bulk",
  }),
  "stream.minutes_delivered": meter(
    "stream.minutes_delivered",
    "minute of live or replay video watched",
    1_000,
    px(700, 737, 197),
    { allowance: "stream.minutes_delivered" },
  ),
  "stream.minutes_stored": meter(
    "stream.minutes_stored",
    "minute of video stored (daily average)",
    1_000,
    px(3_500, 3_681, 982),
    {
      aggregation: "daily_average",
      stripe: PERIOD_CLOSE("stream.minutes_stored"),
      allowance: "stream.minutes_stored",
    },
  ),
  "api.requests": meter("api.requests", "developer API request", 10_000, px(500, 526, 141), {
    allowance: "api.requests",
    rule: "R1",
  }),
  "checks.identity": meter(
    "checks.identity",
    "optional identity check (adults)",
    1,
    px(500, 526, 141),
    {
      freeWhenRequired: true,
    },
  ),
  "checks.background": meter(
    "checks.background",
    "UAE background check (adults)",
    1,
    px(23_500, 23_500, 6_600),
    {
      exception: {
        name: "Background checks at cost",
        reason: "R4 exception (D9): a safeguarding measure, sold at cost with no markup",
      },
    },
  ),
  "wearables.connected_athletes": meter(
    "wearables.connected_athletes",
    "connected athlete-month",
    1,
    null,
    { rule: "R1" },
  ),
  "payroll.employees": meter(
    "payroll.employees",
    "employee-month above the included number",
    1,
    null,
    {
      rule: "R1",
    },
  ),
};

export const METER_KEYS = Object.keys(METERS) as readonly MeterKey[];

// ── Add-ons (the Apps marketplace, table 2.4) ───────────────────────────────────────────────

export type AddOnId =
  | "basic_look"
  | "e_signatures"
  | "own_domain"
  | "white_label"
  | "email_sender"
  | "whatsapp_number"
  | "payroll"
  | "live_streaming"
  | "developer_api"
  | "branded_app"
  | "ads_connector"
  | "extra_academy"
  | "extra_branch"
  | "extra_staff_login"
  | "premium_support"
  | "guided_onboarding"
  | "identity_checks"
  | "background_checks"
  | "wearables"
  | "planner"
  | "sms_sender_ae"
  | "sms_sender_sa"
  | "shop"
  | "showcase"
  | "operations"
  | "video_analysis";

/** How an add-on stands on one plan. */
export type AddOnOnPlan =
  /** Included free. `quantity` units included (payroll employees, wearables, API requests). */
  | { kind: "included"; quantity?: number; perUnit?: Prices }
  /** Sold at `amount` a month (or once, for one-off add-ons); `perUnit` past `includedUnits`. */
  | { kind: "price"; amount: Prices; setup?: Prices; includedUnits?: number; perUnit?: Prices }
  /** Agreed in the Enterprise Order Form. */
  | { kind: "contract" }
  /** Not sold on this plan (below its minimum plan, or unlisted). */
  | { kind: "not_sold" };

export interface AddOnDefinition {
  id: AddOnId;
  name: string;
  kind: "feature" | "capacity" | "service" | "one_off" | "usage" | "connection";
  /**
   * How the flat price is billed: with the plan's interval (yearly = 10 months for 12, D20),
   * always yearly (the branded app), once, or per unit / event (usage is always monthly).
   */
  billing: "plan_interval" | "year" | "one_off" | "per_unit_month" | "per_event";
  minimumPlan: AcademyPlanId | null;
  perPlan: Readonly<Record<AcademyPlanId, AddOnOnPlan>>;
  /** Allowance the add-on brings with it (live streaming: 500 stored / 10,000 delivered). */
  includedUnits?: Partial<Record<AllowanceKey, number>>;
  /** A free Connection that does the same job (G1 counts the add-on at half its price). */
  freeSubstitute?: string;
  onDowngrade: "convert_to_paid" | "end_at_period_end" | "run_to_term_end";
  /**
   * Whether it can be bought today. Owner decision (2026-11-16, ACA-1542): every add-on is `live`,
   * so `live` is the default of `addOn()`. `soon` / `after_launch` are Coming: shown, never sold
   * (add-on-availability.ts reads them for every surface; each one must be named, with the reason, in the
   * test-local `COMING_ADD_ONS` table of `__tests__/pricing-catalogue.test.ts`, or that test fails). The
   * Ads connector is `soon` (CTO 28 Nov: off sale until it
   * connects something); so are Shop, Showcase, Workforce and Video analysis (ACA-754: amounts wait
   * for the owner). `unlisted` stays for an add-on that must never be shown; none is today (the
   * SMS sender IDs are Live at "price on request", D4: no quote yet, so no invented amount).
   */
  launchState: "live" | "soon" | "after_launch" | "unlisted";
  /** Must be named in a signed DPIA before it is sold (D25: Cloudflare Stream, outside the UAE). */
  needsDpia?: boolean;
  rule: PriceRule | null;
  /** Fair-use note shown with it. */
  fairUse?: string;
  /** The meter its per-unit price is billed on (payroll employees, connected athletes). */
  unitMeter?: MeterKey;
  /** A smaller version sold on some plans (G2 compares only the same version). */
  variants?: Partial<Record<AcademyPlanId, string>>;
}

const inc = (quantity?: number, perUnit?: Prices): AddOnOnPlan => ({
  kind: "included",
  ...(quantity === undefined ? {} : { quantity }),
  ...(perUnit ? { perUnit } : {}),
});
const sold = (
  amount: Prices,
  more: { setup?: Prices; includedUnits?: number; perUnit?: Prices } = {},
): AddOnOnPlan => ({ kind: "price", amount, ...more });
const NO: AddOnOnPlan = { kind: "not_sold" };
const CONTRACT: AddOnOnPlan = { kind: "contract" };
const ZERO = px(0, 0, 0);
/**
 * A Coming add-on whose amounts wait for the owner (ACA-754): not sold on any plan, so it carries
 * no price, makes no Stripe price and cannot be checked out. G3 lets a Coming add-on stand so.
 */
const AWAITING_PRICE: Readonly<Record<AcademyPlanId, AddOnOnPlan>> = {
  starter: NO,
  pro: NO,
  business: NO,
  enterprise: NO,
};

const addOn = (
  d: Omit<AddOnDefinition, "onDowngrade" | "launchState" | "rule"> &
    Partial<Pick<AddOnDefinition, "onDowngrade" | "launchState" | "rule">>,
): AddOnDefinition => ({ onDowngrade: "convert_to_paid", launchState: "live", rule: "R1", ...d });

export const ADD_ONS: Readonly<Record<AddOnId, AddOnDefinition>> = {
  basic_look: addOn({
    id: "basic_look",
    name: "Basic academy look (crest and colours)",
    kind: "feature",
    billing: "plan_interval",
    minimumPlan: null,
    perPlan: { starter: inc(), pro: inc(), business: inc(), enterprise: inc() },
    rule: null,
  }),
  // D13: included on every plan (consents and pickup authorisations ride on it).
  e_signatures: addOn({
    id: "e_signatures",
    name: "E-signatures",
    kind: "feature",
    billing: "plan_interval",
    minimumPlan: null,
    perPlan: { starter: inc(), pro: inc(), business: inc(), enterprise: inc() },
    rule: null,
    fairUse: "500 envelopes a month",
  }),
  // Owner 15 Nov, item 7 (ACA-750, row 0.14): AED 29 a month on every plan below Business;
  // Business and Enterprise include it. Connecting a domain checks the running add-on
  // (tenancy `tenant_add_ons`) or a plan with `customDomains`.
  own_domain: addOn({
    id: "own_domain",
    name: "Own domain",
    kind: "feature",
    billing: "plan_interval",
    minimumPlan: "starter",
    perPlan: {
      starter: sold(same(2_900, 900)),
      pro: sold(same(2_900, 900)),
      business: inc(),
      enterprise: inc(),
    },
  }),
  // D26: from Pro; Business includes it.
  white_label: addOn({
    id: "white_label",
    name: "White label (hide “Powered by”, own fonts)",
    kind: "feature",
    billing: "plan_interval",
    minimumPlan: "pro",
    perPlan: { starter: NO, pro: sold(same(29_900, 8_400)), business: inc(), enterprise: inc() },
    onDowngrade: "end_at_period_end",
  }),
  email_sender: addOn({
    id: "email_sender",
    name: "Own email sender",
    kind: "feature",
    billing: "plan_interval",
    minimumPlan: "starter",
    perPlan: {
      starter: sold(same(14_900, 4_200)),
      pro: sold(same(14_900, 4_200)),
      business: inc(),
      enterprise: inc(),
    },
  }),
  // D16: included from Business; the academy's own Meta account stays a free Connection.
  whatsapp_number: addOn({
    id: "whatsapp_number",
    name: "Own WhatsApp number (on Academorix's WhatsApp account)",
    kind: "service",
    billing: "plan_interval",
    minimumPlan: "starter",
    perPlan: {
      starter: sold(same(14_900, 4_200), { setup: same(39_900, 11_200) }),
      pro: sold(same(9_900, 2_800), { setup: same(39_900, 11_200) }),
      business: inc(),
      enterprise: inc(),
    },
    freeSubstitute:
      "The academy's own WhatsApp Business account (a free Connection, billed by Meta)",
    rule: "R3",
  }),
  payroll: addOn({
    id: "payroll",
    name: "Payroll and WPS",
    kind: "feature",
    billing: "plan_interval",
    minimumPlan: "starter",
    perPlan: {
      starter: sold(same(7_900, 2_300), { includedUnits: 5, perUnit: same(900, 253) }),
      pro: sold(same(5_900, 1_700), { includedUnits: 5, perUnit: same(900, 253) }),
      business: inc(25, same(700, 197)),
      enterprise: inc(100, same(500, 141)),
    },
    unitMeter: "payroll.employees",
  }),
  // D15: included on Enterprise only; Pro 249, Business 199. D25: DPIA names Cloudflare Stream.
  live_streaming: addOn({
    id: "live_streaming",
    name: "Live streaming",
    kind: "feature",
    billing: "plan_interval",
    minimumPlan: "pro",
    perPlan: {
      starter: NO,
      pro: sold(same(24_900, 7_000)),
      business: sold(same(19_900, 5_600)),
      enterprise: inc(),
    },
    includedUnits: { "stream.minutes_stored": 500, "stream.minutes_delivered": 10_000 },
    onDowngrade: "end_at_period_end",
    needsDpia: true,
    rule: "R2b",
  }),
  developer_api: addOn({
    id: "developer_api",
    name: "Developer API",
    kind: "feature",
    billing: "plan_interval",
    minimumPlan: "business",
    perPlan: { starter: NO, pro: NO, business: inc(100_000), enterprise: inc(1_000_000) },
    onDowngrade: "end_at_period_end",
  }),
  // D14: from Business, 749 a month billed yearly + 2,900 setup; 549 on Enterprise (not free).
  branded_app: addOn({
    id: "branded_app",
    name: "Branded store app (own Apple and Google accounts)",
    kind: "service",
    billing: "year",
    minimumPlan: "business",
    perPlan: {
      starter: NO,
      pro: NO,
      business: sold(same(74_900, 21_100), { setup: same(290_000, 81_400) }),
      enterprise: sold(same(54_900, 15_400), { setup: same(290_000, 81_400) }),
    },
    onDowngrade: "run_to_term_end",
    rule: "R3",
  }),
  // CTO 28 Nov: off sale until it connects something. Its prices stay the plan's (shown nowhere as
  // a purchase while Coming); an academy that already holds it keeps it (tenancy add-on-sale-rule.ts).
  ads_connector: addOn({
    id: "ads_connector",
    name: "Ads connector",
    kind: "feature",
    billing: "plan_interval",
    minimumPlan: "pro",
    perPlan: {
      starter: NO,
      pro: sold(same(19_900, 5_600)),
      business: sold(same(16_900, 4_800)),
      enterprise: inc(),
    },
    onDowngrade: "end_at_period_end",
    launchState: "soon",
    rule: "R3",
  }),
  extra_academy: addOn({
    id: "extra_academy",
    name: "Extra academy",
    kind: "capacity",
    billing: "plan_interval",
    minimumPlan: "pro",
    perPlan: {
      starter: NO,
      pro: sold(same(34_900, 9_800)),
      business: sold(same(32_900, 9_300)),
      enterprise: CONTRACT,
    },
    rule: "R2",
  }),
  extra_branch: addOn({
    id: "extra_branch",
    name: "Extra branch",
    kind: "capacity",
    billing: "plan_interval",
    minimumPlan: "starter",
    perPlan: {
      starter: sold(same(9_900, 2_800)),
      pro: sold(same(9_900, 2_800)),
      business: sold(same(7_900, 2_300)),
      enterprise: inc(),
    },
    rule: "R2",
  }),
  extra_staff_login: addOn({
    id: "extra_staff_login",
    name: "Extra staff login",
    kind: "capacity",
    billing: "plan_interval",
    minimumPlan: "starter",
    perPlan: {
      starter: sold(same(1_500, 500)),
      pro: sold(same(1_200, 400)),
      business: inc(),
      enterprise: inc(),
    },
    rule: "R2",
  }),
  // No WhatsApp line: our own WhatsApp Business account is not set up (landing truth, ACA-2971).
  premium_support: addOn({
    id: "premium_support",
    name: "Premium support (4 h response, quarterly review)",
    kind: "service",
    billing: "plan_interval",
    minimumPlan: "starter",
    perPlan: {
      starter: sold(same(44_900, 12_600)),
      pro: sold(same(44_900, 12_600)),
      business: sold(same(41_900, 11_800)),
      enterprise: inc(),
    },
    rule: "R3",
  }),
  // One-off. Starter gets the light version (10 h). Enterprise includes it, with a 12-month term.
  guided_onboarding: addOn({
    id: "guided_onboarding",
    name: "Guided onboarding (data import, 2 trainings)",
    kind: "one_off",
    billing: "one_off",
    minimumPlan: "starter",
    perPlan: {
      starter: sold(same(190_000, 53_300)),
      pro: sold(same(290_000, 81_400)),
      business: sold(same(290_000, 81_400)),
      enterprise: inc(),
    },
    variants: { starter: "light (10 hours)" },
    rule: "R3",
  }),
  // D10: checks a safeguarding rule requires are free; optional checks AED 5.
  identity_checks: addOn({
    id: "identity_checks",
    name: "Identity checks",
    kind: "usage",
    billing: "per_event",
    minimumPlan: "starter",
    perPlan: {
      starter: sold(ZERO, { perUnit: px(500, 526, 141) }),
      pro: sold(ZERO, { perUnit: px(500, 526, 141) }),
      business: sold(ZERO, { perUnit: px(500, 526, 141) }),
      enterprise: sold(ZERO, { perUnit: px(500, 526, 141) }),
    },
    rule: "R4",
  }),
  // D9: at cost. A staff member may upload their own certificate for free.
  background_checks: addOn({
    id: "background_checks",
    name: "Background checks (UAE)",
    kind: "usage",
    billing: "per_event",
    minimumPlan: "starter",
    perPlan: {
      starter: sold(ZERO, { perUnit: px(23_500, 23_500, 6_600) }),
      pro: sold(ZERO, { perUnit: px(23_500, 23_500, 6_600) }),
      business: sold(ZERO, { perUnit: px(23_500, 23_500, 6_600) }),
      enterprise: sold(ZERO, { perUnit: px(23_500, 23_500, 6_600) }),
    },
    rule: "R4",
  }),
  wearables: addOn({
    id: "wearables",
    name: "Wearables (Footbar, with guardian consent)",
    kind: "usage",
    billing: "per_unit_month",
    minimumPlan: "starter",
    perPlan: {
      starter: sold(ZERO, { perUnit: same(600, 169) }),
      pro: sold(ZERO, { perUnit: same(500, 141) }),
      business: sold(ZERO, { perUnit: same(400, 113) }),
      enterprise: inc(100, same(300, 85)),
    },
    unitMeter: "wearables.connected_athletes",
  }),
  // Planner by Academorix (ACA-1332, ACA-1334): included at no extra charge on every plan from Starter
  // up (CTO ruling 2 Dec, delegated by the owner). There is NO Planner price: every cell is `inc()`
  // with no amount, `rule` is null and no Stripe price or meter exists for it, so nothing can bill
  // it. It is `live`, so the app gate admits it through the plan (`appIncludedInPlan`); an academy
  // that already holds it (an Ops grant in `tenant_add_ons`) keeps its row and keeps working.
  planner: addOn({
    id: "planner",
    name: "Planner by Academorix",
    kind: "feature",
    billing: "plan_interval",
    minimumPlan: "starter",
    perPlan: { starter: inc(), pro: inc(), business: inc(), enterprise: inc() },
    onDowngrade: "end_at_period_end",
    rule: null,
  }),
  // D4: Live (owner, ACA-1542) but with no amount until a UAE aggregator / Unifonic quote arrives:
  // `contract` on every plan = price on request, never an invented price.
  sms_sender_ae: addOn({
    id: "sms_sender_ae",
    name: "Own SMS sender ID, UAE",
    kind: "service",
    billing: "plan_interval",
    minimumPlan: null,
    perPlan: { starter: CONTRACT, pro: CONTRACT, business: CONTRACT, enterprise: CONTRACT },
    freeSubstitute: "The academy's own Unifonic or Twilio account (a free Connection)",
    rule: null,
  }),
  sms_sender_sa: addOn({
    id: "sms_sender_sa",
    name: "Own SMS sender ID, KSA",
    kind: "service",
    billing: "plan_interval",
    minimumPlan: null,
    perPlan: { starter: CONTRACT, pro: CONTRACT, business: CONTRACT, enterprise: CONTRACT },
    freeSubstitute: "The academy's own Unifonic account (a free Connection)",
    rule: null,
  }),
  // ACA-754 (P20): the four add-ons the catalogue lacked, listed with NO amount (CTO ruling 1 Dec:
  // no price is set without the owner's "prices yes"). Each is `soon` (Coming: shown, never sold)
  // and `AWAITING_PRICE` on every plan, so no checkout, Stripe price or plan bundle exists for it,
  // and no minimum plan is set. The amounts, plan inclusion and minimum plan wait for the owner;
  // putting one on sale is its prices here, `live`, and dropping its line from the test-local
  // `COMING_ADD_ONS` table in `__tests__/pricing-catalogue.test.ts`.
  shop: addOn({
    id: "shop",
    name: "Shop",
    kind: "feature",
    billing: "plan_interval",
    minimumPlan: null,
    perPlan: AWAITING_PRICE,
    onDowngrade: "end_at_period_end",
    launchState: "soon",
    rule: null,
  }),
  showcase: addOn({
    id: "showcase",
    name: "Showcase",
    kind: "feature",
    billing: "plan_interval",
    minimumPlan: null,
    perPlan: AWAITING_PRICE,
    onDowngrade: "end_at_period_end",
    launchState: "soon",
    rule: null,
  }),
  // Workforce (tasks, checklists, duty rota). The id stays `operations`, the one the landing maps
  // its Workforce page to (addons-prices.constant.ts `PRICE_BOOK_ID`, owner 16 Nov, D2).
  operations: addOn({
    id: "operations",
    name: "Workforce (tasks, checklists, duty rota)",
    kind: "feature",
    billing: "plan_interval",
    minimumPlan: null,
    perPlan: AWAITING_PRICE,
    onDowngrade: "end_at_period_end",
    launchState: "soon",
    rule: null,
  }),
  // Video analysis is meant to be bought as credit packs (`VIDEO_PACKS`, ai-top-ups.ts, behind
  // `billing.packs.video`, off everywhere until the video runner is real). The entry exists so
  // every surface knows the add-on; it carries no amount, so no Stripe price is made for it.
  video_analysis: addOn({
    id: "video_analysis",
    name: "Video analysis (credit packs)",
    kind: "usage",
    billing: "per_event",
    minimumPlan: null,
    perPlan: AWAITING_PRICE,
    onDowngrade: "end_at_period_end",
    launchState: "soon",
    rule: null,
  }),
};

export const ADD_ON_IDS = Object.keys(ADD_ONS) as readonly AddOnId[];

// ── Plans (§3.1) ────────────────────────────────────────────────────────────────────────────

export interface PlanCatalogueEntry {
  planId: AcademyPlanId;
  /** Monthly price; Enterprise's is "from". The price books hold every market (version 4). */
  monthly: Prices;
  priceFrom: boolean;
  capacity: {
    athletes: number;
    /** Athletes up to cap × (100 + this) ÷ 100, rounded down, are never billed. */
    athleteTolerancePct: number;
    academies: number;
    /** null = unlimited. */
    branches: number | null;
    staffLogins: number | null;
  };
  /** Per athlete-month past the tolerance, counted on the month's peak day. */
  athleteOverage: Prices;
  allowances: Readonly<Record<AllowanceKey, number>>;
  /** Add-ons included free (with their included quantity where it matters). */
  includedAddOns: readonly AddOnId[];
  payFeeBps: number;
  /** The lowest fee a contract may agree; null = the list fee applies. */
  payFeeFloorBps: number | null;
  support: {
    level: "standard" | "chat" | "priority" | "premium";
    /** Included support hours a month (EST, replaced after 3 months of data, D27). */
    hoursEst: number;
    words: string;
  };
  minimumTermMonths: number;
}

const GB_PER_PLAN = (plan: AcademyPlanId): number =>
  Math.round((ACADEMY_PLANS[plan].storageBytes ?? 0) / 1024 ** 3);

/** The add-ons a plan includes, read from `ADD_ONS` (one source). */
export const includedAddOns = (plan: AcademyPlanId): AddOnId[] =>
  ADD_ON_IDS.filter((id) => ADD_ONS[id].perPlan[plan].kind === "included");

const plan = (
  planId: AcademyPlanId,
  monthly: Prices,
  athleteOverage: Prices,
  allowances: Omit<
    Record<AllowanceKey, number>,
    "ai.credits" | "storage.gb_month" | "video.footage_minutes"
  >,
  support: PlanCatalogueEntry["support"],
  extra: { payFeeFloorBps?: number; minimumTermMonths?: number } = {},
): PlanCatalogueEntry => {
  const def = ACADEMY_PLANS[planId];
  return {
    planId,
    monthly,
    priceFrom: def.priceFrom,
    capacity: {
      athletes: def.limits.athletes ?? 0,
      athleteTolerancePct: 5,
      academies: def.organization.academies ?? 0,
      branches: def.limits.branches,
      staffLogins: def.limits.staffLogins,
    },
    athleteOverage,
    allowances: {
      "ai.credits": AI_TOKEN_CREDITS_PER_MONTH[planId] ?? 0,
      "storage.gb_month": GB_PER_PLAN(planId),
      "video.footage_minutes": VIDEO_ANALYSES_PER_MONTH[planId] * VIDEO_MINUTES_PER_UNIT,
      ...allowances,
    },
    includedAddOns: includedAddOns(planId),
    payFeeBps: def.payFeeBps,
    payFeeFloorBps: extra.payFeeFloorBps ?? null,
    support,
    minimumTermMonths: extra.minimumTermMonths ?? 1,
  };
};

/** D1–D3, D23, D24: the plan table of §3.1. */
export const PLAN_CATALOGUE: Readonly<Record<AcademyPlanId, PlanCatalogueEntry>> = {
  starter: plan(
    "starter",
    same(24_900, 7_000),
    same(300, 85),
    {
      sms: 25,
      whatsapp: 300,
      "email.bulk": 1_000,
      "stream.minutes_stored": 0,
      "stream.minutes_delivered": 0,
      "api.requests": 0,
    },
    { level: "standard", hoursEst: 0.25, words: "Help centre and email, 2 business days" },
  ),
  pro: plan(
    "pro",
    same(44_900, 12_600),
    same(200, 57),
    {
      sms: 50,
      whatsapp: 600,
      "email.bulk": 3_000,
      "stream.minutes_stored": 0,
      "stream.minutes_delivered": 0,
      "api.requests": 0,
    },
    { level: "chat", hoursEst: 0.5, words: "Chat, 1 business day" },
  ),
  business: plan(
    "business",
    same(109_900, 30_900),
    same(200, 57),
    {
      sms: 100,
      whatsapp: 1_000,
      "email.bulk": 5_000,
      "stream.minutes_stored": 0,
      "stream.minutes_delivered": 0,
      "api.requests": 100_000,
    },
    { level: "priority", hoursEst: 1, words: "Priority, same day, phone" },
  ),
  enterprise: plan(
    "enterprise",
    same(329_900, 92_600),
    same(125, 36),
    {
      sms: 200,
      whatsapp: 2_500,
      "email.bulk": 25_000,
      "stream.minutes_stored": 1_000,
      "stream.minutes_delivered": 20_000,
      "api.requests": 1_000_000,
    },
    { level: "premium", hoursEst: 3, words: "Named manager, 4-hour response" },
    { payFeeFloorBps: 40, minimumTermMonths: 12 },
  ),
};

/** The trial (§3.1): 15 days on Pro, no card, set-up mode holds messages; its own allowances. */
export const TRIAL_CATALOGUE = {
  days: TRIAL_DAYS,
  plan: TRIAL_PLAN,
  cardNeeded: false,
  /** Messages to families wait in set-up mode until the academy goes live. */
  messagesHeld: true,
  /** The trial keeps its hard stop at the trial plan's athletes. */
  athletesHardStop: ACADEMY_PLANS[TRIAL_PLAN].limits.athletes,
  allowances: {
    "ai.credits": AI_TRIAL_TOKEN_CREDITS,
    "video.footage_minutes": 2 * 60,
    "storage.gb_month": GB_PER_PLAN(TRIAL_PLAN),
  },
} as const;

// ── Packs (§2.3; prepaid, 12 months, oldest used first; storage packs renew monthly) ────────

export type PackId =
  | "sms_ae_500"
  | "sms_ae_2000"
  | "sms_sa_500"
  | "sms_sa_2000"
  | "whatsapp_2000"
  | "whatsapp_10000"
  | "stream_delivered_10000"
  | "storage_50"
  | "storage_250"
  | "storage_1tb";

export interface PackDefinition {
  id: PackId;
  meter: MeterKey;
  units: number;
  /** Currencies it is sold in (a UAE SMS pack has no SAR price; a KSA one no AED price). */
  prices: Readonly<Partial<Record<CatalogueCurrency, number>>>;
  /** One-off Checkout, or a recurring item on the subscription (storage). */
  billing: "one_off" | "monthly";
}

/** The AI credit and video packs are `SIDEKICK_PACKS` and `VIDEO_PACKS` (ai-top-ups.ts). */
export const PACKS: Readonly<Record<PackId, PackDefinition>> = {
  sms_ae_500: {
    id: "sms_ae_500",
    meter: "sms.segments.ae",
    units: 500,
    prices: { AED: 35_900, USD: 10_100 },
    billing: "one_off",
  },
  sms_ae_2000: {
    id: "sms_ae_2000",
    meter: "sms.segments.ae",
    units: 2_000,
    prices: { AED: 137_900, USD: 38_700 },
    billing: "one_off",
  },
  sms_sa_500: {
    id: "sms_sa_500",
    meter: "sms.segments.sa",
    units: 500,
    prices: { SAR: 59_900, USD: 16_500 },
    billing: "one_off",
  },
  sms_sa_2000: {
    id: "sms_sa_2000",
    meter: "sms.segments.sa",
    units: 2_000,
    prices: { SAR: 239_900, USD: 65_900 },
    billing: "one_off",
  },
  whatsapp_2000: {
    id: "whatsapp_2000",
    meter: "whatsapp.utility.ae",
    units: 2_000,
    prices: same(21_900, 6_200),
    billing: "one_off",
  },
  whatsapp_10000: {
    id: "whatsapp_10000",
    meter: "whatsapp.utility.ae",
    units: 10_000,
    prices: same(99_900, 28_100),
    billing: "one_off",
  },
  stream_delivered_10000: {
    id: "stream_delivered_10000",
    meter: "stream.minutes_delivered",
    units: 10_000,
    prices: same(6_500, 1_900),
    billing: "one_off",
  },
  storage_50: {
    id: "storage_50",
    meter: "storage.gb_month",
    units: 50,
    prices: same(2_900, 900),
    billing: "monthly",
  },
  storage_250: {
    id: "storage_250",
    meter: "storage.gb_month",
    units: 250,
    prices: same(12_900, 3_700),
    billing: "monthly",
  },
  storage_1tb: {
    id: "storage_1tb",
    meter: "storage.gb_month",
    units: 1_024,
    prices: same(49_900, 14_000),
    billing: "monthly",
  },
};

export const PACK_IDS = Object.keys(PACKS) as readonly PackId[];

// ── Enterprise terms (D2, D21) ──────────────────────────────────────────────────────────────

/**
 * What an academy owes for guided onboarding when it leaves Enterprise inside its 12-month
 * minimum term (D21): 2,900 × remaining months ÷ 12, rounded up to the minor unit.
 */
export function onboardingClawbackMinor(
  monthsServed: number,
  currency: CatalogueCurrency = "AED",
): number {
  const term = PLAN_CATALOGUE.enterprise.minimumTermMonths;
  // The full onboarding price (2,900), as sold on Pro and Business.
  const remaining = Math.max(0, term - Math.max(0, Math.floor(monthsServed)));
  const onboarding = ADD_ONS.guided_onboarding.perPlan.pro;
  const price = onboarding.kind === "price" ? onboarding.amount[currency] : 0;
  return Math.ceil((price * remaining) / term);
}

// ── Rating one month (the rater the ledger will run; §3.3 worked bills) ────────────────────

/** One month of an academy's use, as billing sees it. */
export interface MonthUsage {
  /** Non-archived athletes on the month's peak day. */
  athletesPeak: number;
  academies: number;
  branches: number;
  staffLogins: number;
  /** Add-ons the academy holds; `units` = payroll employees or connected athletes. */
  addOns: readonly { id: AddOnId; units?: number }[];
  /** Billable (never safety-exempt) use per meter this month. */
  meters: Readonly<Partial<Record<MeterKey, number>>>;
}

export interface BillLine {
  /** "plan", "athletes", "add_on:<id>", "meter:<key>", "best_price_adjustment". */
  key: string;
  amountMinor: number;
}

export interface MonthBill {
  plan: AcademyPlanId;
  currency: CatalogueCurrency;
  lines: BillLine[];
  totalMinor: number;
  /** What this plan cannot provide (an add-on below its minimum plan, an academy on Starter). */
  unavailable: string[];
}

const ceilDiv = (a: number, b: number) => Math.ceil(a / b);

/** Price `units` of a meter past its allowance, rounded up to the minor unit. */
const meterAmount = (key: MeterKey, units: number, currency: CatalogueCurrency): number => {
  const m = METERS[key];
  if (!m.overage || units <= 0) return 0;
  return ceilDiv(units * m.overage[currency], m.per);
};

/** Athletes never billed on a plan: cap × 1.05, rounded down (52 / 210 / 787 / 2,100). */
export const athleteTolerance = (p: AcademyPlanId): number => {
  const c = PLAN_CATALOGUE[p].capacity;
  return Math.floor((c.athletes * (100 + c.athleteTolerancePct)) / 100);
};

/** A held add-on's charge on a plan; null when the plan does not sell it. */
function addOnAmount(
  id: AddOnId,
  on: AcademyPlanId,
  units: number,
  currency: CatalogueCurrency,
): number | null {
  const a = ADD_ONS[id].perPlan[on];
  if (a.kind === "not_sold") return null;
  if (a.kind === "contract") return 0;
  if (a.kind === "included") {
    const over = a.quantity === undefined ? 0 : Math.max(0, units - a.quantity);
    return a.perUnit ? over * a.perUnit[currency] : 0;
  }
  const over = Math.max(0, units - (a.includedUnits ?? 0));
  return a.amount[currency] + (a.perUnit ? over * a.perUnit[currency] : 0);
}

/**
 * The bill one month of `usage` produces on `on`, before the best-price cap: plan, athletes past
 * the tolerance, extra academies / branches / staff logins, held add-ons (included ones free),
 * and usage past the plan's allowances (plus what a held add-on brings, e.g. streaming minutes).
 * SMS and WhatsApp allowances are shared: UAE use is covered first, then KSA (an SMS KSA segment
 * counting 1.65). Packs are not applied here; the ledger applies them before overage.
 */
export function rateMonth(
  on: AcademyPlanId,
  usage: MonthUsage,
  currency: CatalogueCurrency = "AED",
): MonthBill {
  const p = PLAN_CATALOGUE[on];
  const lines: BillLine[] = [{ key: "plan", amountMinor: p.monthly[currency] }];
  const unavailable: string[] = [];
  const push = (key: string, amountMinor: number) => {
    if (amountMinor > 0) lines.push({ key, amountMinor });
  };

  push(
    "athletes",
    Math.max(0, usage.athletesPeak - athleteTolerance(on)) * p.athleteOverage[currency],
  );
  const capacityLine = (id: AddOnId, used: number, included: number | null) => {
    const over = included === null ? 0 : Math.max(0, used - included);
    if (over === 0) return;
    const one = addOnAmount(id, on, 1, currency);
    if (one === null) unavailable.push(`add_on:${id}`);
    else push(`add_on:${id}`, over * one);
  };
  capacityLine("extra_academy", usage.academies, p.capacity.academies);
  capacityLine("extra_branch", usage.branches, p.capacity.branches);
  capacityLine("extra_staff_login", usage.staffLogins, p.capacity.staffLogins);

  const bonus: Partial<Record<AllowanceKey, number>> = {};
  for (const held of usage.addOns) {
    const amount = addOnAmount(held.id, on, held.units ?? 0, currency);
    if (amount === null) {
      unavailable.push(`add_on:${held.id}`);
      continue;
    }
    push(`add_on:${held.id}`, amount);
    if (ADD_ONS[held.id].perPlan[on].kind === "price")
      for (const [k, n] of Object.entries(ADD_ONS[held.id].includedUnits ?? {}))
        bonus[k as AllowanceKey] = (bonus[k as AllowanceKey] ?? 0) + (n ?? 0);
  }

  // Allowances, then overage. Shared allowances are spent in meter order (UAE first).
  const left: Record<AllowanceKey, number> = { ...p.allowances };
  for (const [k, n] of Object.entries(bonus)) left[k as AllowanceKey] += n ?? 0;
  for (const key of METER_KEYS) {
    const used = usage.meters[key] ?? 0;
    if (used <= 0) continue;
    const m = METERS[key];
    let over = used;
    if (m.allowance) {
      const covered = Math.min(used, Math.floor((left[m.allowance] * 1_000) / m.weightPermille));
      left[m.allowance] -= ceilDiv(covered * m.weightPermille, 1_000);
      over = used - covered;
    }
    push(`meter:${key}`, meterAmount(key, over, currency));
  }

  return {
    plan: on,
    currency,
    lines,
    totalMinor: lines.reduce((s, l) => s + l.amountMinor, 0),
    unavailable,
  };
}

/** The next plan up (null for Enterprise). */
export const nextPlan = (p: AcademyPlanId): AcademyPlanId | null =>
  ACADEMY_PLAN_IDS[ACADEMY_PLAN_IDS.indexOf(p) + 1] ?? null;

export interface CappedBill extends MonthBill {
  /** The total before the cap. */
  uncappedMinor: number;
  /** Business → Enterprise: Ops is told when Enterprise would bill less (G6 flags, never caps). */
  opsFlag: { cheaperPlan: AcademyPlanId; totalMinor: number } | null;
}

/**
 * The best-price cap (G6, D7). On Starter and Pro, plan + add-ons + capacity + overage never
 * exceeds what the next self-serve plan would bill for the same month; the difference is one
 * "best price adjustment" line. On Business, Ops is flagged when Enterprise would bill less.
 */
export function cappedMonth(
  on: AcademyPlanId,
  usage: MonthUsage,
  currency: CatalogueCurrency = "AED",
): CappedBill {
  const own = rateMonth(on, usage, currency);
  const up = nextPlan(on);
  const result: CappedBill = { ...own, uncappedMinor: own.totalMinor, opsFlag: null };
  if (!up) return result;
  const next = rateMonth(up, usage, currency);
  if (next.unavailable.length > 0 || next.totalMinor >= own.totalMinor) return result;
  if (on === "business") {
    result.opsFlag = { cheaperPlan: up, totalMinor: next.totalMinor };
    return result;
  }
  const adjustment = next.totalMinor - own.totalMinor;
  return {
    ...result,
    lines: [...own.lines, { key: "best_price_adjustment", amountMinor: adjustment }],
    totalMinor: next.totalMinor,
  };
}

// ── The catalogue as one value (the versioned record holds the same shape) ─────────────────

/**
 * Everything a catalogue version holds: plans, add-ons, packs, meters, the trial and the founding
 * offers. Pure data. The code's own book is `CODE_CATALOGUE_BOOK`; the website service stores
 * versions of the same shape and runs `catalogueProblems(book)` on them (one set of checks).
 */
export interface CatalogueBook {
  plans: Readonly<Record<AcademyPlanId, PlanCatalogueEntry>>;
  addOns: Readonly<Record<AddOnId, AddOnDefinition>>;
  packs: Readonly<Record<PackId, PackDefinition>>;
  meters: Readonly<Record<MeterKey, MeterDefinition>>;
  trial: typeof TRIAL_CATALOGUE;
  foundingOffers: Readonly<Record<string, FoundingOffer>>;
}

export const CODE_CATALOGUE_BOOK: CatalogueBook = {
  plans: PLAN_CATALOGUE,
  addOns: ADD_ONS,
  packs: PACKS,
  meters: METERS,
  trial: TRIAL_CATALOGUE,
  // The founding offer's terms are Ops-global settings (ACA-2135); the code book shows their defaults.
  foundingOffers: { [FOUNDING_OFFER_KEY]: FOUNDING_OFFER_DEFAULTS },
};

// ── Governance (§4.1) ───────────────────────────────────────────────────────────────────────

/** Price of a `kind: "price"` add-on on a plan in AED, else null. */
const aedPrice = (
  id: AddOnId,
  p: AcademyPlanId,
  addOns: Readonly<Record<AddOnId, AddOnDefinition>> = ADD_ONS,
): number | null => {
  const a = addOns[id].perPlan[p];
  return a.kind === "price" ? a.amount.AED : null;
};

/**
 * G4: the athlete count at which a plan's athlete overage alone reaches the next plan's price
 * (119 / 535 / 1,887 on the D1–D29 prices). Null on Enterprise.
 */
export const athleteCrossover = (p: AcademyPlanId): number | null =>
  athleteCrossoverIn(p, PLAN_CATALOGUE);

/** `athleteCrossover` on any catalogue's plans (a stored version is checked with the same rule). */
export function athleteCrossoverIn(
  p: AcademyPlanId,
  plans: Readonly<Record<AcademyPlanId, PlanCatalogueEntry>>,
): number | null {
  const up = nextPlan(p);
  if (!up) return null;
  const gap = plans[up].monthly.AED - plans[p].monthly.AED;
  const c = plans[p].capacity;
  const tolerance = Math.floor((c.athletes * (100 + c.athleteTolerancePct)) / 100);
  return tolerance + ceilDiv(gap, plans[p].athleteOverage.AED);
}

/**
 * G7: the card volume a month (minor units) at which the lower Pay fee of the next plan pays for
 * the price gap (AED 40,000 / 260,000 / 880,000).
 */
export function payFeeBreakEvenMinor(p: AcademyPlanId): number | null {
  const up = nextPlan(p);
  if (!up) return null;
  const gap = PLAN_CATALOGUE[up].monthly.AED - PLAN_CATALOGUE[p].monthly.AED;
  const bps = PLAN_CATALOGUE[p].payFeeBps - PLAN_CATALOGUE[up].payFeeBps;
  return bps > 0 ? ceilDiv(gap * 10_000, bps) : null;
}

/**
 * Every governance rule the catalogue breaks, in words (empty = it passes). Run by the tests and,
 * later, by the Ops version editor before a version can be published.
 *   G2 — an add-on never costs less on a lower plan, and once included it stays included above.
 *   G3 — not sold below its minimum plan; sold or included from it upwards (unless unlisted,
 *        or Coming and not sold on any plan while its amounts wait for the owner).
 *   G4 — athlete overage reaches the next plan's price before the next plan's cap.
 *   Plan prices here match `ACADEMY_PLANS` (AED) and the add-on seats there match table 2.4.
 */
export function catalogueProblems(book: CatalogueBook = CODE_CATALOGUE_BOOK): string[] {
  const addOns = book.addOns;
  const plans = book.plans;
  const problems: string[] = [];
  const rank = (p: AcademyPlanId) => ACADEMY_PLAN_IDS.indexOf(p);
  for (const id of ADD_ON_IDS) {
    const a = addOns[id];
    let includedBelow = false;
    let lowerPrice: number | null = null;
    let lowerVariant: string | undefined;
    // A Coming add-on not sold on any plan is waiting for its amounts (ACA-754): G3 skips it.
    const awaitingPrice =
      a.launchState !== "live" && Object.values(a.perPlan).every((on) => on.kind === "not_sold");
    for (const p of ACADEMY_PLAN_IDS) {
      const variant = a.variants?.[p];
      if (variant !== lowerVariant) lowerPrice = null;
      lowerVariant = variant;
      const on = a.perPlan[p];
      if (includedBelow && on.kind !== "included")
        problems.push(`G2: ${id} is included below ${p} but not on ${p}`);
      if (on.kind === "included") includedBelow = true;
      const price = aedPrice(id, p, addOns);
      if (price !== null && lowerPrice !== null && price > lowerPrice)
        problems.push(`G2: ${id} costs more on ${p} than on a lower plan`);
      if (price !== null) lowerPrice = price;
      const below = a.minimumPlan !== null && rank(p) < rank(a.minimumPlan);
      if (below && on.kind !== "not_sold")
        problems.push(`G3: ${id} is offered on ${p}, below its minimum plan ${a.minimumPlan}`);
      if (!below && a.launchState !== "unlisted" && !awaitingPrice && on.kind === "not_sold")
        problems.push(`G3: ${id} is not offered on ${p}, at or above its minimum plan`);
    }
  }
  for (const p of ACADEMY_PLAN_IDS) {
    const up = nextPlan(p);
    const crossing = athleteCrossoverIn(p, plans);
    if (up && crossing !== null && crossing > plans[up].capacity.athletes)
      problems.push(`G4: ${p} athletes reach ${up}'s price only at ${crossing}, past its cap`);
    if (plans[p].monthly.AED !== ACADEMY_PLANS[p].monthlyPriceMinor)
      problems.push(`plan: ${p} AED price differs from ACADEMY_PLANS`);
    const seats = ACADEMY_PLANS[p].organization.addOnMonthlyMinor;
    const academy = aedPrice("extra_academy", p, addOns);
    const branch = aedPrice("extra_branch", p, addOns);
    if ((seats?.academy ?? null) !== academy || (seats?.branch ?? null) !== branch)
      problems.push(`plan: ${p} add-on seats differ from the extra academy / branch add-ons`);
  }
  return problems;
}

// ── Stripe (D8, D19, D20; §7.2) ─────────────────────────────────────────────────────────────

/**
 * The lookup key of an add-on, pack or metered price (§7.2):
 * `ax_{kind}_{id}_{plan}_{interval}_v{version}_{currency}`. Plan prices keep their existing
 * key (`priceLookupKey` in tenancy), created on first use by the billing provider.
 */
export function catalogueLookupKey(p: {
  kind: "addon" | "setup" | "pack" | "meter";
  id: string;
  plan: AcademyPlanId | "all";
  interval: BillingInterval | "once";
  currency: CatalogueCurrency;
  version?: number;
}): string {
  const id = p.id.replaceAll(".", "_");
  return `ax_${p.kind}_${id}_${p.plan}_${p.interval}_v${p.version ?? PRICING_CATALOGUE_VERSION}_${p.currency.toLowerCase()}`;
}

/** One Stripe object the owner creates (or the sync creates) for this catalogue version. */
export interface StripeCatalogueObject {
  object: "meter" | "price";
  /** Product name the price hangs off (one product per add-on, pack and meter). */
  product: string;
  lookupKey: string;
  currency: CatalogueCurrency | null;
  /** Unit amount in minor units (per `per` units for a metered price). */
  unitAmountMinor: number | null;
  interval: BillingInterval | "once" | null;
  /** Metered prices: the meter's event name and how many units the amount covers. */
  meterEventName?: string;
  per?: number;
}

/**
 * Every Stripe object the catalogue needs beyond the plan prices: one Meter per billable meter
 * with an overage price, and per currency a monthly metered price for it; flat add-ons per plan
 * that sells them, monthly and yearly (10 months for 12, D20; the branded app yearly only);
 * setup fees and one-off packs once; storage packs monthly. All `tax_behavior: exclusive`.
 */
export function stripeCatalogueObjects(
  book: CatalogueBook = CODE_CATALOGUE_BOOK,
  version: number = PRICING_CATALOGUE_VERSION,
): StripeCatalogueObject[] {
  const addOns = book.addOns;
  const meters = book.meters;
  const packs = book.packs;
  const plans = book.plans;
  const meterKeys = Object.keys(meters) as MeterKey[];
  const addOnIds = Object.keys(addOns) as AddOnId[];
  const packIds = Object.keys(packs) as PackId[];
  const out: StripeCatalogueObject[] = [];
  for (const key of meterKeys) {
    const m = meters[key];
    out.push({
      object: "meter",
      product: `Academorix usage · ${m.unit}`,
      lookupKey: m.stripe.eventName,
      currency: null,
      unitAmountMinor: null,
      interval: null,
      meterEventName: m.stripe.eventName,
    });
    const priced: { plan: AcademyPlanId | "all"; amount: Prices }[] = m.overage
      ? [{ plan: "all", amount: m.overage }]
      : key === "athletes.active"
        ? ACADEMY_PLAN_IDS.map((p) => ({ plan: p, amount: plans[p].athleteOverage }))
        : [];
    for (const { plan: on, amount } of priced)
      for (const currency of CATALOGUE_CURRENCIES)
        out.push({
          object: "price",
          product: `Academorix usage · ${m.unit}`,
          lookupKey: catalogueLookupKey({
            kind: "meter",
            id: key,
            plan: on,
            interval: "month",
            currency,
            version,
          }),
          currency,
          unitAmountMinor: amount[currency],
          interval: "month",
          meterEventName: m.stripe.eventName,
          per: m.per,
        });
  }
  for (const id of addOnIds) {
    const a = addOns[id];
    if (a.launchState === "unlisted") continue;
    for (const p of ACADEMY_PLAN_IDS) {
      const on = a.perPlan[p];
      const intervals: (BillingInterval | "once")[] =
        a.billing === "one_off" ? ["once"] : a.billing === "year" ? ["year"] : ["month", "year"];
      for (const currency of CATALOGUE_CURRENCIES) {
        if (on.kind === "price" && on.amount[currency] > 0)
          for (const interval of intervals)
            out.push({
              object: "price",
              product: `Academorix ${a.name}`,
              lookupKey: catalogueLookupKey({
                kind: "addon",
                id,
                plan: p,
                interval,
                currency,
                version,
              }),
              currency,
              unitAmountMinor:
                interval === "year" ? on.amount[currency] * yearMonths(a) : on.amount[currency],
              interval,
            });
        // Per-unit prices are metered on the add-on's own meter (identity and background checks
        // are the `checks.*` meters' prices above).
        const perUnit = on.kind === "price" || on.kind === "included" ? on.perUnit : undefined;
        if (perUnit && a.unitMeter)
          out.push({
            object: "price",
            product: `Academorix ${a.name}`,
            lookupKey: catalogueLookupKey({
              kind: "meter",
              id: a.unitMeter,
              plan: p,
              interval: "month",
              currency,
              version,
            }),
            currency,
            unitAmountMinor: perUnit[currency],
            interval: "month",
            meterEventName: meters[a.unitMeter].stripe.eventName,
            per: 1,
          });
        if (on.kind === "price" && on.setup)
          out.push({
            object: "price",
            product: `Academorix ${a.name} · setup`,
            lookupKey: catalogueLookupKey({
              kind: "setup",
              id,
              plan: p,
              interval: "once",
              currency,
              version,
            }),
            currency,
            unitAmountMinor: on.setup[currency],
            interval: "once",
          });
      }
    }
  }
  for (const id of packIds) {
    const k = packs[id];
    for (const currency of CATALOGUE_CURRENCIES) {
      const amount = k.prices[currency];
      if (amount === undefined) continue;
      const interval = k.billing === "monthly" ? "month" : "once";
      out.push({
        object: "price",
        product: `Academorix pack · ${id}`,
        lookupKey: catalogueLookupKey({
          kind: "pack",
          id,
          plan: "all",
          interval,
          currency,
          version,
        }),
        currency,
        unitAmountMinor: amount,
        interval,
      });
    }
  }
  return out;
}

/**
 * Months a yearly flat add-on charges: the plan's "10 for 12" (D20), except an add-on billed
 * yearly by nature (the branded app), which is 12 × its monthly price.
 */
export const yearMonths = (a: AddOnDefinition): number =>
  a.billing === "year" ? 12 : ANNUAL_MONTHS_CHARGED;

/**
 * Stripe's anchor configuration for a new monthly subscription without a trial (D19, M3): renew on
 * the 1st, 00:00:00 UTC (a yearly plan starts on its purchase day; a trial converts on its last day).
 * Stripe works the timestamp out when the subscription is created, so a Checkout that completes
 * after the month turns never carries a stale anchor. Stripe's Checkout can't combine it with a
 * trial ("Checkout doesn't support combining a trial with the billing cycle anchor",
 * docs.stripe.com/billing/subscriptions/billing-cycle, read 2026-11-14): a checkout during a trial
 * keeps the trial-end anchor.
 */
export const BILLING_CYCLE_ANCHOR_CONFIG = {
  day_of_month: 1,
  hour: 0,
  minute: 0,
  second: 0,
} as const;

/**
 * An organization add-on seat (extra academy / branch) per month in `currency`, from the
 * catalogue (AED, SAR, USD; QAR uses the AED digits as the price books do). Null when the plan
 * does not sell it, or the currency has no authored add-on price yet (quoted by sales).
 */
export function seatMonthlyMinor(
  planId: AcademyPlanId,
  kind: "academy" | "branch",
  currency: string,
): number | null {
  const on = ADD_ONS[kind === "academy" ? "extra_academy" : "extra_branch"].perPlan[planId];
  if (on.kind !== "price") return null;
  const c = currency.toUpperCase() === "QAR" ? "AED" : currency.toUpperCase();
  return (CATALOGUE_CURRENCIES as readonly string[]).includes(c)
    ? on.amount[c as CatalogueCurrency]
    : null;
}

/**
 * The anchor of a new monthly subscription without a trial (D19): 00:00 UTC on the 1st of the next
 * month. The first period is prorated up to it. Yearly plans and trial conversions are not anchored.
 */
export function billingCycleAnchor(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}
