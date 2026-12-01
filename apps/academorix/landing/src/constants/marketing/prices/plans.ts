/**
 * The plan cards' price tables, from the price book only (ACA-2366, CTO decision 26 Nov 2026).
 *
 * A plan card in a page document (`{ id, monthly, yearly, fromPrice?, overage, limits, … }`) may
 * come from the Sanity dataset, where a table is typed by hand: a SAR column could be the AED digits
 * with a SAR label. The ruling: a price in a currency comes from the authored price book (row 20.17,
 * ACA-333), never from a typed number; a currency the book does not author is left out, so the page
 * shows the AED price (`priceIn` in `components/land/sections/pricing/pricing-math.ts`) until that
 * market has its own.
 *
 * The source is the price book in code (`./book.constant.ts`, each currency on the version checkouts quote it
 * on) with the public catalogue laid over it when the endpoint answers: the same amounts a checkout
 * charges. A plan the book does not know (an editor's own card) is left as the document has it.
 * Pure: no fetch, no React.
 */
import type { PublicCatalogue } from "@academorix/api";

import {
  ACADEMY_PLAN_IDS,
  priceBookVersionAt,
  quotableVersionAt,
  quotedPeriodMinor,
  type AcademyPlanId,
} from "../../../functions/marketing/plan-facts.function";

import { priceTable } from "./book.constant";
import { PRICE_CURRENCIES } from "./currency.constant";

/** currency → integer minor units. */
type Table = Record<string, number>;

/** What the price book says a plan costs, per currency (minor units). */
export interface PlanPrices {
  /** Per month, billed monthly. */
  monthly: Table;
  /** Per month, billed yearly (the year is twelve of these). */
  yearly: Table;
  /** Per extra athlete, per month. */
  overage: Table;
}

/** A plan's per-month price on yearly billing, from the version each currency is quoted on. */
function yearlyFromBook(plan: AcademyPlanId, at: Date): Table {
  const out: Table = {};
  for (const currency of PRICE_CURRENCIES) {
    const version =
      quotableVersionAt(at, "high", currency)?.version ??
      (currency === "USD" ? null : priceBookVersionAt(at).version);
    if (version === null) continue;
    const year = quotedPeriodMinor({ book: "high", version, currency }, plan, "year");
    if (year !== null && Number.isInteger(year / 12)) out[currency] = year / 12;
  }
  return out;
}

/** The catalogue's yearly amounts (what a year is charged) as per-month amounts. */
function yearlyFromCatalogue(base: Table, wire: PublicCatalogue["plans"][number]): Table {
  const out = { ...base };
  for (const [currency, a] of Object.entries(wire.yearly ?? {})) {
    const perMonth = a && Number.isFinite(a.amountMinor) ? a.amountMinor / 12 : NaN;
    if (Number.isInteger(perMonth)) out[currency] = perMonth;
  }
  return out;
}

/** Every plan's prices: the code price book, with the catalogue over it when it answered. */
export function planPrices(
  catalogue: PublicCatalogue | null,
  at?: Date,
): Record<string, PlanPrices> {
  const table = priceTable(catalogue, at);
  const when = at ?? new Date();
  const out: Record<string, PlanPrices> = {};
  for (const id of ACADEMY_PLAN_IDS) {
    out[id] = {
      monthly: { ...table[`plan.${id}.month`] },
      yearly: yearlyFromBook(id, when),
      overage: { ...table[`plan.${id}.overage`] },
    };
  }
  for (const wire of catalogue?.plans ?? []) {
    const plan = out[wire.id];
    if (plan) plan.yearly = yearlyFromCatalogue(plan.yearly, wire);
  }
  return out;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether two tables carry the same currencies with the same amounts. */
function same(a: Record<string, unknown>, b: Table): boolean {
  const ka = Object.keys(a).filter((k) => a[k] !== undefined && a[k] !== null);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

/**
 * A plan card with each price table the document has replaced by the book's: exactly the
 * currencies the book authors (a typed currency it does not author is dropped). A table the
 * document leaves out (`null`: a contract, priced with the academy) stays out.
 */
export function bookPlanCard(
  node: Record<string, unknown>,
  prices: Record<string, PlanPrices>,
): Record<string, unknown> {
  const plan = typeof node.id === "string" ? prices[node.id] : undefined;
  if (!plan || Object.keys(plan.monthly).length === 0) return node;
  let out: Record<string, unknown> | null = null;
  const put = (field: string, book: Table) => {
    const typed = node[field];
    if (!isRecord(typed) || Object.keys(book).length === 0 || same(typed, book)) return;
    (out ??= { ...node })[field] = { ...book };
  };
  put("monthly", plan.monthly);
  put("yearly", plan.yearly);
  put("fromPrice", plan.monthly);
  put("overage", plan.overage);
  return out ?? node;
}

/** Whether a node of a document is a plan card. */
const isPlanCard = (node: Record<string, unknown>): boolean =>
  typeof node.id === "string" && "monthly" in node && "overage" in node && "limits" in node;

/**
 * `value` with every plan card's price tables taken from the price book (`planPrices`). The same
 * object back when nothing differs, so a document seeded from the book comes back untouched.
 * Typed `unknown` in and out: the caller (`applyCatalogue`) owns the document's type.
 */
export function withBookPlanPrices(value: unknown, prices: Record<string, PlanPrices>): unknown {
  if (Array.isArray(value)) {
    let out: unknown[] | null = null;
    value.forEach((v, i) => {
      const n = withBookPlanPrices(v, prices);
      if (n !== v) (out ??= [...value])[i] = n;
    });
    return out ?? value;
  }
  if (!isRecord(value)) return value;
  const node = isPlanCard(value) ? bookPlanCard(value, prices) : value;
  let out: Record<string, unknown> | null = node === value ? null : { ...node };
  for (const [k, v] of Object.entries(node)) {
    if (
      isPlanCard(node) &&
      (k === "monthly" || k === "yearly" || k === "fromPrice" || k === "overage")
    )
      continue;
    const n = withBookPlanPrices(v, prices);
    if (n !== v) (out ??= { ...node })[k] = n;
  }
  return out ?? value;
}
