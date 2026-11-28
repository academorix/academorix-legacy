import {
  ACADEMY_PLANS,
  CATALOGUE_CURRENCIES,
  PLAN_CATALOGUE,
  athleteTolerance,
  cappedMonth,
  isAcademyPlanId,
  type CatalogueCurrency,
} from "@academorix/domain";

/*
 * Billing and usage, overage (R1-73, ACA-840): what the academy's plan bills above its allowance
 * this month, from today's counts, on the catalogue (`cappedMonth` in @academorix/domain, the
 * rating the usage ledger and Ops use). Capacity only: athletes past the plan's tolerance (cap +
 * 5 %), extra branches and staff logins (normally refused by the plan limits, so they show only
 * after a downgrade), and the best-price adjustment that keeps Starter and Pro below the next plan.
 * Metered use (messages, AI credits past the allowance, footage) is not in this figure: it is rated
 * by the usage ledger. Pure: the plan view (`plans.ts`) calls it with its own counts.
 *
 * Null (nothing to show) without a plan record, outside an active plan (a trial stops at its
 * allowance, so nothing is billed above it), on Enterprise (the contract prices it) and for a
 * currency the catalogue has no prices in.
 */

export type OverageLineKey =
  | "athletes"
  | "extra_branch"
  | "extra_staff_login"
  | "best_price_adjustment";

export interface PlanOverageWire {
  currency: string;
  /** The athlete price: included on the plan, never billed up to `free`, `perExtraMinor` each past it. */
  athletes: {
    included: number;
    free: number;
    perExtraMinor: number;
    /** Athletes past `free` today; null when the server could not count athletes. */
    extra: number | null;
  };
  /**
   * Lines above the plan price, integer minor units; `units` is how many extras the line bills (0
   * on the adjustment, which is negative). Empty when nothing is billed above the plan.
   */
  lines: { key: OverageLineKey; units: number; amountMinor: number }[];
  /** Sum of `lines` (never below 0). */
  totalMinor: number;
}

export interface OverageCounts {
  athletes: number | null;
  branches: number;
  staffLogins: number | null;
}

const isCatalogueCurrency = (c: string): c is CatalogueCurrency =>
  (CATALOGUE_CURRENCIES as readonly string[]).includes(c);

export function planOverage(
  plan: string | null,
  status: string | null,
  counts: OverageCounts,
  currency: string,
): PlanOverageWire | null {
  if (!plan || !isAcademyPlanId(plan) || status !== "active") return null;
  if (ACADEMY_PLANS[plan].priceFrom || !isCatalogueCurrency(currency)) return null;
  const entry = PLAN_CATALOGUE[plan];
  const free = athleteTolerance(plan);
  const bill = cappedMonth(
    plan,
    {
      athletesPeak: counts.athletes ?? 0,
      academies: entry.capacity.academies,
      branches: counts.branches,
      staffLogins: counts.staffLogins ?? 0,
      addOns: [],
      meters: {},
    },
    currency,
  );
  const over = (used: number | null, included: number | null) =>
    used === null || included === null ? 0 : Math.max(0, used - included);
  const extraAthletes = over(counts.athletes, free);
  const unitsOf: Record<string, number> = {
    athletes: extraAthletes,
    "add_on:extra_branch": over(counts.branches, entry.capacity.branches),
    "add_on:extra_staff_login": over(counts.staffLogins, entry.capacity.staffLogins),
    best_price_adjustment: 0,
  };
  const keyOf: Record<string, OverageLineKey> = {
    athletes: "athletes",
    "add_on:extra_branch": "extra_branch",
    "add_on:extra_staff_login": "extra_staff_login",
    best_price_adjustment: "best_price_adjustment",
  };
  const lines = bill.lines.flatMap((l) => {
    const key = keyOf[l.key];
    return key ? [{ key, units: unitsOf[l.key] ?? 0, amountMinor: l.amountMinor }] : [];
  });
  return {
    currency,
    athletes: {
      included: entry.capacity.athletes,
      free,
      perExtraMinor: entry.athleteOverage[currency],
      extra: counts.athletes === null ? null : extraAthletes,
    },
    lines,
    totalMinor: Math.max(
      0,
      lines.reduce((s, l) => s + l.amountMinor, 0),
    ),
  };
}
