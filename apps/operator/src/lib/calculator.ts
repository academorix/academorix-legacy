/*
 * Ops sales calculator (R1-32f, board `OpsCalculator`): turns what the catalogue's own rater
 * answers into a quote. The rating itself (`cappedMonth` in `@academorix/domain`) applies the
 * plan price, athletes past the tolerance, extra academies / branches / staff logins, add-ons and
 * the best-price cap, and answers one MONTH. When the cap fires the bill is the next plan's, so the
 * screen rates that plan (`rateMonth`) and passes its lines, never the adjustment. This file adds no price, discount or rule: the screen
 * hands it the catalogue's own terms (the plan's yearly price from the price book, each held
 * add-on's interval, months per year and setup fee) and it sorts every line by how it is charged.
 *
 * Pure: no value imports, so it can be tested without the workspace. Money is integer minor units
 * of one currency; the screen shows it through `format.money` only.
 */

export type BillingPeriod = "month" | "year";

/** How a line is charged. */
export type Cadence =
  /** With the plan's interval (a month, or a year). */
  | "period"
  /** Usage, billed every month even on a yearly plan. */
  | "monthly"
  /** Once a year whatever the plan's interval (the branded app). */
  | "yearly"
  /** Once (a setup fee, a one-off add-on). */
  | "once";

/** A line of `cappedMonth` / `rateMonth`: its key and its amount for one month. */
export interface RatedLine {
  key: string;
  amountMinor: number;
}

/** Billing kind of an add-on, as the catalogue words it (`AddOnDefinition.billing`). */
export type AddOnBilling = "plan_interval" | "year" | "one_off" | "per_unit_month" | "per_event";

/** What the catalogue says about one held add-on. */
export interface AddOnTerms {
  billing: AddOnBilling;
  /** Months its flat price charges for a year (`yearMonths(addOn)`: 10, or 12 for a yearly add-on). */
  yearMonths: number;
  /** The flat monthly price on the plan; the rest of its rated line is per-unit usage. */
  flatMinor: number;
  /** One-off setup fee, 0 when none. */
  setupMinor: number;
}

export interface Charge {
  /** The rated line's key, `<key>:units` for an add-on's per-unit part, `setup:<id>` for a fee. */
  key: string;
  cadence: Cadence;
  /** The amount in its own cadence (a yearly line is the whole year's). */
  amountMinor: number;
}

export interface Quote {
  charges: Charge[];
  /** Charged with each billing period. */
  periodMinor: number;
  /** Usage billed every month. */
  monthlyMinor: number;
  /** Charged once a year whatever the interval. */
  yearlyMinor: number;
  /** Charged once (setup fees, one-off add-ons). */
  onceMinor: number;
  /** Everything recurring over a year (the one-off excluded). */
  perYearMinor: number;
  /** `perYearMinor` over twelve, rounded: the catalogue has no per-month figure for a mixed quote. */
  perMonthMinor: number;
}

export interface QuoteInput {
  /** The lines `rateMonth` rated for one month on the plan actually billed (no adjustment line). */
  lines: readonly RatedLine[];
  period: BillingPeriod;
  /** The held add-ons' catalogue terms, by add-on id (capacity add-ons are not held, so absent). */
  addOns: Readonly<Record<string, AddOnTerms>>;
  /** The plan's price for a year from the price book (`quotedPeriodMinor`), as the Price books screen shows it. */
  planYearMinor: number | null;
  /** Months a yearly plan charges (`ANNUAL_MONTHS_CHARGED`), the fallback when the book has no yearly price. */
  annualMonths: number;
}

const ADD_ON_PREFIX = "add_on:";

/** A whole number of at least `min` (anything else becomes `min`). */
export function wholeCount(value: number, min = 0): number {
  return Number.isFinite(value) ? Math.max(min, Math.floor(value)) : min;
}

export function quote(input: QuoteInput): Quote {
  const { period, annualMonths } = input;
  const charges: Charge[] = [];
  const add = (key: string, cadence: Cadence, amountMinor: number) => {
    if (amountMinor !== 0) charges.push({ key, cadence, amountMinor });
  };

  for (const l of input.lines) {
    if (l.key === "plan") {
      add(
        l.key,
        "period",
        period === "year" ? (input.planYearMinor ?? l.amountMinor * annualMonths) : l.amountMinor,
      );
    } else if (l.key === "best_price_adjustment") {
      // The adjustment is a monthly difference between two plans' whole bills: it cannot be scaled
      // to a year. Rate the plan the cap points to instead (the screen does) and pass its lines.
      throw new Error(
        "best_price_adjustment: quote the plan the cap points to, not the adjustment",
      );
    } else if (l.key.startsWith(ADD_ON_PREFIX)) {
      const terms = input.addOns[l.key.slice(ADD_ON_PREFIX.length)];
      if (!terms) {
        // Extra academies, branches and staff logins: flat, with the plan's interval.
        add(l.key, "period", period === "year" ? l.amountMinor * annualMonths : l.amountMinor);
        continue;
      }
      const flat =
        terms.billing === "per_unit_month" ? 0 : Math.min(terms.flatMinor, l.amountMinor);
      const usage = l.amountMinor - flat;
      if (terms.billing === "one_off") add(l.key, "once", flat);
      else if (terms.billing === "year") add(l.key, "yearly", flat * terms.yearMonths);
      else add(l.key, "period", period === "year" ? flat * terms.yearMonths : flat);
      add(`${l.key}:units`, "monthly", usage);
    } else {
      // "athletes" and "meter:*": usage is billed monthly.
      add(l.key, "monthly", l.amountMinor);
    }
  }
  for (const [id, terms] of Object.entries(input.addOns))
    add(`setup:${id}`, "once", terms.setupMinor);

  const sum = (c: Cadence) =>
    charges.reduce((s, x) => (x.cadence === c ? s + x.amountMinor : s), 0);
  const periodMinor = sum("period");
  const monthlyMinor = sum("monthly");
  const yearlyMinor = sum("yearly");
  const perYearMinor =
    (period === "year" ? periodMinor : periodMinor * 12) + monthlyMinor * 12 + yearlyMinor;
  return {
    charges,
    periodMinor,
    monthlyMinor,
    yearlyMinor,
    onceMinor: sum("once"),
    perYearMinor,
    perMonthMinor: Math.round(perYearMinor / 12),
  };
}

/** One row of the copied quote: what it is, how it is charged, the amount already formatted. */
export interface QuoteTextRow {
  label: string;
  detail?: string;
  value: string;
}

/**
 * The quote as plain text, for sales to paste into an email or a chat: a heading, the usage it was
 * rated for, one line per charge, then the totals. Every word and amount arrives already
 * translated and formatted by the screen; this only lays them out.
 */
export function quoteText(input: {
  heading: string;
  usage: string;
  rows: readonly QuoteTextRow[];
  totals: readonly QuoteTextRow[];
  footnotes?: readonly string[];
}): string {
  const line = (r: QuoteTextRow) =>
    r.detail ? `- ${r.label} (${r.detail}): ${r.value}` : `- ${r.label}: ${r.value}`;
  return [
    input.heading,
    input.usage,
    "",
    ...input.rows.map(line),
    "",
    ...input.totals.map(line),
    ...(input.footnotes?.length ? ["", ...input.footnotes] : []),
  ].join("\n");
}
