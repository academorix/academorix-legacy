/**
 * The best-price example month of `/pricing/add-ons`: one illustrative usage on Pro, rated by the
 * catalogue's own rater (`cappedMonth`, G6) in each currency the catalogue authors. The usage is an
 * illustration, not a customer. Its lines are the `example.*` price tokens.
 *
 * Built from what production runs only (landing truth, ACA-2971): no Coming add-on and no add-on
 * or meter production is not configured for (`NOT_CONFIGURED_ADD_ONS`, `NOT_CONFIGURED_CHANNELS`),
 * so Own WhatsApp number and WhatsApp messages stay out of it. White label (on sale, included on
 * Business) took Own WhatsApp number's place, so the example still shows the best-price
 * adjustment it is there for. The guard (`scripts/live-claims.test.mjs`) holds this.
 */
import {
  ACADEMY_PLANS,
  cappedMonth,
  rateMonth,
  type AcademyPlanId,
  type CatalogueCurrency,
  type MonthUsage,
} from "../../../functions/marketing/plan-facts.function";

export const EXAMPLE_PLAN: AcademyPlanId = "pro";
export const EXAMPLE_UP: AcademyPlanId = "business";
export const EXAMPLE_PAYROLL = 19;
export const EXAMPLE_USAGE: MonthUsage = {
  athletesPeak: 180,
  academies: 1,
  branches: 3,
  staffLogins: 17,
  addOns: [
    { id: "white_label" },
    { id: "email_sender" },
    { id: "payroll", units: EXAMPLE_PAYROLL },
  ],
  meters: {
    "ai.credits": 1_800,
    "video.footage_minutes": 300,
    "sms.segments.ae": 120,
  },
};

const ADDON_LINES = [
  "add_on:white_label",
  "add_on:email_sender",
  "add_on:extra_branch",
  "add_on:extra_staff_login",
];

/** How many branches and staff logins the example adds past the plan's own. */
export const EXTRA_BRANCHES = Math.max(
  0,
  EXAMPLE_USAGE.branches - (ACADEMY_PLANS[EXAMPLE_PLAN].limits.branches ?? EXAMPLE_USAGE.branches),
);
export const EXTRA_STAFF = Math.max(
  0,
  EXAMPLE_USAGE.staffLogins -
    (ACADEMY_PLANS[EXAMPLE_PLAN].limits.staffLogins ?? EXAMPLE_USAGE.staffLogins),
);

/** The example's lines in minor units of `currency` (the `example.*` keys). */
export function exampleLines(currency: CatalogueCurrency): Record<string, number> {
  const own = cappedMonth(EXAMPLE_PLAN, EXAMPLE_USAGE, currency);
  const next = rateMonth(EXAMPLE_UP, EXAMPLE_USAGE, currency);
  const sum = (test: (key: string) => boolean) =>
    own.lines.filter((l) => test(l.key)).reduce((s, l) => s + l.amountMinor, 0);
  const adjustment = sum((k) => k === "best_price_adjustment");
  return {
    plan: sum((k) => k === "plan"),
    addons: sum((k) => ADDON_LINES.includes(k)),
    payroll: sum((k) => k === "add_on:payroll"),
    use: sum((k) => k.startsWith("meter:") || k === "athletes"),
    subtotal: own.uncappedMinor,
    adjustment: adjustment < 0 ? -adjustment : 0,
    next: next.totalMinor,
    total: own.totalMinor,
  };
}

/** True when the best-price cap lowers the example's bill (a negative adjustment line). */
export const exampleHasAdjustment = (): boolean => (exampleLines("AED").adjustment ?? 0) > 0;
