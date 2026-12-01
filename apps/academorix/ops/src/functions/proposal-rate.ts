import {
  ADD_ON_IDS,
  ADD_ONS,
  ANNUAL_MONTHS_CHARGED,
  cappedMonth,
  nextPlan,
  priceBookVersionAt,
  quotableVersionAt,
  quotedPeriodMinor,
  rateMonth,
  yearMonths,
  type AcademyPlanId,
  type AddOnId,
  type CatalogueCurrency,
  type MonthUsage,
} from "@academorix/domain";

import { quote, type AddOnTerms, type BillingPeriod, type Quote } from "./calculator.function.ts";

/*
 * Ops > Proposals (R1-32c, ACA-1015): rates a proposal's terms the way Ops > Calculator does, so a
 * proposal offers exactly the calculator's quote. The catalogue's own rater (`cappedMonth`) prices
 * one month; when the best-price rule fires the bill is the next plan's, rated with its own lines;
 * the plan's year comes from the Gulf price book at the version checkouts quote; `quote()` in
 * `./calculator.function.ts` sorts the lines by how they are charged. No price, discount or rule here.
 *
 * Value imports from @academorix/domain, so it is exercised through the screen and the service's
 * checks, not the node test runner.
 */

/** Capacity add-ons are counts on the form, not choices. */
const CAPACITY_ADD_ONS: readonly AddOnId[] = ["extra_academy", "extra_branch", "extra_staff_login"];

export interface ProposalTerms {
  currency: CatalogueCurrency;
  plan: AcademyPlanId;
  period: BillingPeriod;
  athletes: number;
  academies: number;
  branches: number;
  staffLogins: number;
  /** The add-ons sales ticked; those the plan does not sell are dropped. */
  held: readonly AddOnId[];
  units: Partial<Record<AddOnId, number>>;
}

export interface RatedProposal {
  billedPlan: AcademyPlanId;
  /** The ticked add-ons this plan sells, with their units. */
  addOns: { id: AddOnId; units: number }[];
  quote: Quote;
  /** Add-on lines the billed plan cannot carry (rated lines' keys). */
  unavailable: readonly string[];
  /** The price book version the plan's year was read at. */
  priceBookVersion: string;
}

/** The add-ons a plan sells by price that a proposal lists (no capacity, unlisted or per-event ones). */
export function addOnOptions(plan: AcademyPlanId): AddOnId[] {
  return ADD_ON_IDS.filter(
    (id) =>
      !CAPACITY_ADD_ONS.includes(id) &&
      ADD_ONS[id].launchState !== "unlisted" &&
      ADD_ONS[id].billing !== "per_event" &&
      ADD_ONS[id].perPlan[plan].kind === "price",
  );
}

/** Whether a held add-on on this plan has a per-unit part (it then takes units). */
export function takesUnits(plan: AcademyPlanId, id: AddOnId): boolean {
  const on = ADD_ONS[id].perPlan[plan];
  return on.kind === "price" && !!on.perUnit;
}

export function rateProposal(t: ProposalTerms, now: Date): RatedProposal {
  const options = addOnOptions(t.plan);
  const selected = t.held.filter((id) => options.includes(id));
  const usage: MonthUsage = {
    athletesPeak: t.athletes,
    academies: t.academies,
    branches: t.branches,
    staffLogins: t.staffLogins,
    addOns: selected.map((id) => ({ id, units: t.units[id] ?? 0 })),
    meters: {},
  };
  const capped = cappedMonth(t.plan, usage, t.currency);
  const billedPlan = capped.lines.some((l) => l.key === "best_price_adjustment")
    ? (nextPlan(t.plan) ?? t.plan)
    : t.plan;
  const billed = billedPlan === t.plan ? capped : rateMonth(billedPlan, usage, t.currency);
  const book = quotableVersionAt(now, "high", t.currency) ?? priceBookVersionAt(now);
  const planYearMinor = quotedPeriodMinor(
    { book: "high", version: book.version, currency: t.currency },
    billedPlan,
    "year",
  );
  const addOns: Record<string, AddOnTerms> = {};
  for (const id of selected) {
    const def = ADD_ONS[id];
    const on = def.perPlan[billedPlan];
    addOns[id] = {
      billing: def.billing,
      yearMonths: yearMonths(def),
      flatMinor: on.kind === "price" ? on.amount[t.currency] : 0,
      setupMinor: on.kind === "price" ? (on.setup?.[t.currency] ?? 0) : 0,
    };
  }
  return {
    billedPlan,
    addOns: selected.map((id) => ({ id, units: takesUnits(t.plan, id) ? (t.units[id] ?? 0) : 0 })),
    quote: quote({
      lines: billed.lines,
      period: t.period,
      addOns,
      planYearMinor,
      annualMonths: ANNUAL_MONTHS_CHARGED,
    }),
    unavailable: billed.unavailable,
    priceBookVersion: String(book.version),
  };
}
