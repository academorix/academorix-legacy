/*
 * Stacking governance (P23, ACA-769). Owner, 13 Nov night: plans differ by capacity, every extra is
 * a priced add-on, and higher plans include add-ons for free, "with governance so a merchant does
 * not keep buying add-ons instead of Business or Enterprise". Two parts live here; both are pure
 * and display only (nothing here refuses a purchase or a price; the server quotes and charges).
 *
 *  - `stackingOffers` / `stackingOffer`: what the add-ons an academy runs (and any it is about to
 *    buy) cost a month on its plan, against how much more a higher plan that includes them costs a
 *    month: "These add-ons cost X a month; Business includes them for Y more." Checkout, the
 *    console's Billing and usage page and Ops read the same answer. `passesGap` is true when the
 *    add-ons cost at least the step up: upgrading is then the better deal.
 *  - `minimumPlanFindings`: the catalogue rule that a gated add-on's minimum plan is one step below
 *    the plan that first includes it, so it can be bought before upgrading (white label: from Pro,
 *    included on Business). The owner's D1–D29 prices (15 Nov) set some add-ons otherwise, so these
 *    are findings Ops reviews on the price list, not catalogue errors (`catalogueProblems` keeps
 *    G2–G4 as the rules a version must pass).
 *
 * Amounts are integer minor units of one catalogue currency; plan prices are the caller's (the
 * academy's own quote), never recomputed here.
 */

import { ACADEMY_PLAN_IDS, type AcademyPlanId } from "../billing/academy-plans";
import {
  ADD_ONS,
  ADD_ON_IDS,
  type AddOnDefinition,
  type AddOnId,
  type CatalogueCurrency,
} from "../billing/pricing-catalogue";

type AddOnCatalogue = Readonly<Record<AddOnId, AddOnDefinition>>;

const rank = (p: AcademyPlanId): number => ACADEMY_PLAN_IDS.indexOf(p);

/** The cheapest plan that includes an add-on, or null when no plan does. */
export function includedFromPlan(
  id: AddOnId,
  addOns: AddOnCatalogue = ADD_ONS,
): AcademyPlanId | null {
  return ACADEMY_PLAN_IDS.find((p) => addOns[id]?.perPlan[p]?.kind === "included") ?? null;
}

/**
 * What an add-on costs a month on a plan, in minor units of `currency`, or null when it is not a
 * flat monthly charge there: included, agreed by contract, not sold, one-off, per event or per unit.
 * The branded app (billed yearly) is priced a month, so it counts at its monthly figure.
 */
export function addOnMonthlyMinor(
  id: AddOnId,
  plan: AcademyPlanId,
  currency: CatalogueCurrency,
  addOns: AddOnCatalogue = ADD_ONS,
): number | null {
  const a = addOns[id];
  if (!a || (a.billing !== "plan_interval" && a.billing !== "year")) return null;
  const on = a.perPlan[plan];
  if (on?.kind !== "price") return null;
  const amount = on.amount[currency];
  return Number.isInteger(amount) && amount > 0 ? amount : null;
}

/** One higher plan that includes some of the academy's paid add-ons. */
export interface StackingOffer {
  /** The higher plan that includes them. */
  plan: AcademyPlanId;
  /** The academy's add-ons that plan includes and that cost a flat monthly price today (catalogue order). */
  addOns: AddOnId[];
  /** What those add-ons cost a month on the academy's plan. */
  stackedMonthlyMinor: number;
  /** How much more the higher plan costs a month than the academy's plan (never below 0). */
  gapMonthlyMinor: number;
  /** The higher plan's monthly price, as quoted to the academy. */
  planMonthlyMinor: number;
  /** True when the add-ons cost at least the step up: upgrading is the better deal. */
  passesGap: boolean;
  currency: CatalogueCurrency;
}

export interface StackingInput {
  /** The academy's plan. */
  plan: AcademyPlanId;
  /** Add-ons it runs, plus any it is about to buy (unknown ids and repeats are ignored). */
  addOns: readonly string[];
  currency: CatalogueCurrency;
  /**
   * Each plan's monthly price in `currency` as the academy is quoted (null or absent = no price,
   * that plan is skipped). The academy's own plan must be priced, else there is no offer.
   */
  planMonthlyMinor: Readonly<Partial<Record<AcademyPlanId, number | null>>>;
  /** Only these plans are offered (checkout: the self-serve plans). Default: every plan. */
  targets?: readonly AcademyPlanId[];
  /** The add-on catalogue in force (default: the code's). */
  catalogue?: AddOnCatalogue;
}

const priced = (v: number | null | undefined): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0;

/**
 * Every higher plan that includes at least one of the academy's paid add-ons, cheapest plan
 * first, with what those add-ons cost a month now and how much more the plan costs.
 */
export function stackingOffers(input: StackingInput): StackingOffer[] {
  const cat = input.catalogue ?? ADD_ONS;
  const own = input.planMonthlyMinor[input.plan];
  if (!priced(own)) return [];
  const held = new Set(input.addOns);
  const paid = ADD_ON_IDS.filter((id) => held.has(id) && cat[id])
    .map((id) => ({ id, minor: addOnMonthlyMinor(id, input.plan, input.currency, cat) }))
    .filter((x): x is { id: AddOnId; minor: number } => x.minor !== null);
  if (paid.length === 0) return [];
  const offers: StackingOffer[] = [];
  for (const up of ACADEMY_PLAN_IDS) {
    if (rank(up) <= rank(input.plan)) continue;
    if (input.targets && !input.targets.includes(up)) continue;
    const price = input.planMonthlyMinor[up];
    if (!priced(price)) continue;
    const covered = paid.filter((x) => cat[x.id].perPlan[up]?.kind === "included");
    if (covered.length === 0) continue;
    const stacked = covered.reduce((s, x) => s + x.minor, 0);
    const gap = Math.max(0, price - own);
    offers.push({
      plan: up,
      addOns: covered.map((x) => x.id),
      stackedMonthlyMinor: stacked,
      gapMonthlyMinor: gap,
      planMonthlyMinor: price,
      passesGap: stacked >= gap,
      currency: input.currency,
    });
  }
  return offers;
}

/**
 * The comparison to show the academy: the cheapest higher plan whose included add-ons cost at
 * least the step up, else the cheapest higher plan that includes any of them (`passesGap` false:
 * the add-ons are still the cheaper way, the line only says what the plan would include). Null
 * when no higher plan includes a paid add-on the academy has.
 */
export function stackingOffer(input: StackingInput): StackingOffer | null {
  const all = stackingOffers(input);
  return all.find((o) => o.passesGap) ?? all[0] ?? null;
}

/** An add-on whose minimum plan is not one step below the plan that first includes it. */
export interface MinimumPlanFinding {
  addOn: AddOnId;
  minimumPlan: AcademyPlanId;
  includedFrom: AcademyPlanId;
  /**
   * `below_step`: sold more than one plan below the plan that includes it (the gate is lower than
   * the rule). `not_before`: sold only from the plan that includes it, so it can never be bought
   * before upgrading.
   */
  kind: "below_step" | "not_before";
}

/**
 * The add-ons that break "a minimum plan is always one step below the plan that includes it".
 * Only gated add-ons count: one sold on every plan (minimum plan the cheapest, or none), one no
 * plan includes, and an unlisted one are left out.
 */
export function minimumPlanFindings(addOns: AddOnCatalogue = ADD_ONS): MinimumPlanFinding[] {
  const findings: MinimumPlanFinding[] = [];
  for (const id of ADD_ON_IDS) {
    const a = addOns[id];
    if (!a || a.minimumPlan === null || a.launchState === "unlisted") continue;
    if (rank(a.minimumPlan) <= 0) continue;
    const from = includedFromPlan(id, addOns);
    if (!from) continue;
    const steps = rank(from) - rank(a.minimumPlan);
    if (steps === 1) continue;
    findings.push({
      addOn: id,
      minimumPlan: a.minimumPlan,
      includedFrom: from,
      kind: steps <= 0 ? "not_before" : "below_step",
    });
  }
  return findings;
}

/*
 * Ops exceptions per academy (ACA-2492): Ops can excuse one academy from the comparison for a
 * while (a sales conversation, a contract price being agreed). While it runs, the academy's own
 * read answers no comparison (Settings › Plan and checkout show no line); Ops still sees the full
 * comparison and the exception. Display only, like the rest of this file: nothing is charged,
 * refused or discounted by it. It always lapses: at most a year, then Ops sets it again or not.
 */

/** The longest an Ops stacking exception runs, in days. */
export const STACKING_EXCEPTION_MAX_DAYS = 365;

/** Whether `days` is a length an Ops stacking exception may run: a whole number of 1 to 365 days. */
export function stackingExceptionDaysOk(days: unknown): days is number {
  return (
    typeof days === "number" &&
    Number.isInteger(days) &&
    days >= 1 &&
    days <= STACKING_EXCEPTION_MAX_DAYS
  );
}
