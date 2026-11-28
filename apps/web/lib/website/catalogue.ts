/**
 * The ONE place the landing reads prices from the website endpoint (`GET /website/public/catalogue`)
 * instead of from the price book in code. Server only.
 *
 * What the endpoint serves while the flag `billing.catalogue.fromRecord` is off is the price book in
 * code, so reading it changes no figure; once an approved version is in force, every price on the
 * site follows it, within a minute (Next's 60 s data cache).
 *
 * Three ways in:
 *   - `getCatalogue()` and the small readers below, for a component that needs a number
 *     (the founding offer's terms, places left, the trial length).
 *   - `applyCatalogue(doc, catalogue)`, for the page documents: the content loader
 *     (`lib/marketing/content/index.ts`) runs every loaded document through it, so every plan card,
 *     the plan comparison, the estimator, the home pricing teaser and the currency list draw the
 *     catalogue's amounts without a component changing. It replaces the PRICE TABLES in the
 *     document (plan monthly / yearly / from / overage, the estimator's add-on prices) and the plan
 *     cards' figures (athletes, branches, staff logins, card fee, the yearly rule). A figure inside a
 *     sentence is a token (`{{price:…}}`, `{{plan:…}}`) that `withPriceTokens` fills.
 *
 * Amounts are integer minor units. The wire's `formatted` strings are per language ("AED 449.00",
 * Arabic digits in Arabic); the site prints prices in one way on every language (code + Latin digits,
 * `sections/pricing/format.ts`), so a reader formats the minor units with the site's formatter. The
 * `formatted` string stays available as `wireText` for a place that wants the endpoint's own.
 *
 * When the endpoint does not answer, every reader answers `null` / the document unchanged: the
 * caller keeps the price book in code, and the read has recorded the fallback (`kind: prices`).
 */
import type {
  AmountsWire,
  CatalogueWireAddOn,
  CatalogueWirePlan,
  PublicCatalogue,
  WebsiteLocale,
} from "@academorix/api";

import {
  defaultCurrencyFor,
  planValueTable,
  priceTable,
  resolvePlanValues,
  resolvePrices,
} from "@/lib/marketing/prices";

import { readCatalogue } from "./client";

export type { PublicCatalogue } from "@academorix/api";

export interface CatalogueRead {
  /** `backend`: the endpoint answered. `code`: it did not (or there is no API here): keep the price book in code. */
  source: "backend" | "code";
  catalogue: PublicCatalogue | null;
}

/** The catalogue in force, memoised for the render. Never throws. */
export async function getCatalogue(): Promise<CatalogueRead> {
  const read = await readCatalogue();
  return read.status === "ok" && Array.isArray(read.data.plans)
    ? { source: "backend", catalogue: read.data }
    : { source: "code", catalogue: null };
}

/* ----------------------------------------------------------------------------------- readers */

/** The amount in `currency` in minor units, or null when the catalogue has none. */
export const minorOf = (
  amounts: AmountsWire | null | undefined,
  currency: string,
): number | null => {
  const v = (amounts as Record<string, { amountMinor: number } | undefined> | null | undefined)?.[
    currency
  ];
  return v && Number.isFinite(v.amountMinor) ? v.amountMinor : null;
};

/** The endpoint's own two-decimal string for a language ("AED 449.00"), or null. */
export const wireText = (
  amounts: AmountsWire | null | undefined,
  currency: string,
  locale: WebsiteLocale,
): string | null =>
  (
    amounts as Record<string, { formatted?: Record<string, string> } | undefined> | null | undefined
  )?.[currency]?.formatted?.[locale] ?? null;

export const planOf = (c: PublicCatalogue, id: string): CatalogueWirePlan | undefined =>
  c.plans.find((p) => p.id === id);

export const addOnOf = (c: PublicCatalogue, id: string): CatalogueWireAddOn | undefined =>
  c.addOns.find((a) => a.id === id);

export const foundingOfferOf = (c: PublicCatalogue, key: string) =>
  c.foundingOffers.find((o) => o.key === key);

/** Places left for a founding offer: only a number the backend returned, never a guess. */
export async function foundingPlacesLeftOf(key: string): Promise<number | null> {
  const { catalogue } = await getCatalogue();
  const left = catalogue ? foundingOfferOf(catalogue, key)?.placesLeft : null;
  return typeof left === "number" && Number.isInteger(left) && left >= 0 ? left : null;
}

/* ----------------------------------------------------------------------------- the documents */

type Table = Record<string, number>;

/** `table` with each currency the wire carries replaced by the wire's amount (others stay). */
function merge(table: Table, amounts: AmountsWire | null | undefined, perMonthOf = 1): Table {
  if (!amounts) return table;
  let out: Table | null = null;
  for (const [currency, a] of Object.entries(amounts)) {
    if (!a || !Number.isFinite(a.amountMinor)) continue;
    const next = a.amountMinor / perMonthOf;
    if (table[currency] === next) continue;
    out ??= { ...table };
    out[currency] = next;
  }
  return out ?? table;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The own-domain add-on's price in the document is Starter's (owner rule: priced on every plan). */
const ownDomainTable = (c: PublicCatalogue): AmountsWire | null => {
  const on = addOnOf(c, "own_domain")?.perPlan.starter;
  return on?.kind === "price" ? (on.amount ?? null) : null;
};

/** A plan card of the pricing document: `{ id, monthly, yearly, fromPrice?, overage, limits, … }`. */
function planCard(node: Record<string, unknown>, c: PublicCatalogue): Record<string, unknown> {
  const plan = typeof node.id === "string" ? planOf(c, node.id) : undefined;
  if (!plan) return node;
  const next = { ...node };
  if (isRecord(node.monthly)) next.monthly = merge(node.monthly as Table, plan.monthly);
  if (isRecord(node.yearly)) next.yearly = merge(node.yearly as Table, plan.yearly, 12);
  if (isRecord(node.fromPrice)) next.fromPrice = merge(node.fromPrice as Table, plan.monthly);
  if (isRecord(node.overage)) next.overage = merge(node.overage as Table, plan.athleteOverage);
  // The card's figures (limits, card fee) follow the catalogue too, so a document never types them.
  // 0 is how the catalogue writes "no fixed number": the card's own value then stays.
  if (typeof node.includedAthletes === "number" && plan.capacity.athletes > 0)
    next.includedAthletes = plan.capacity.athletes;
  if ("maxBranches" in node) next.maxBranches = plan.capacity.branches;
  if ("staffLogins" in node) next.staffLogins = plan.capacity.staffLogins;
  if (typeof node.paymentFeeBps === "number" && Number.isFinite(plan.payFeeBps))
    next.paymentFeeBps = plan.payFeeBps;
  return next;
}

/** An estimator add-on: `{ id, label, prices: [{ plan, price?, included? }] }`. */
function estimatorAddOn(
  node: Record<string, unknown>,
  c: PublicCatalogue,
): Record<string, unknown> {
  const add = typeof node.id === "string" ? addOnOf(c, node.id) : undefined;
  if (!add || !Array.isArray(node.prices)) return node;
  const prices = node.prices.map((row: unknown) => {
    if (!isRecord(row) || !isRecord(row.price) || typeof row.plan !== "string") return row;
    const amounts =
      node.id === "own_domain"
        ? ownDomainTable(c)
        : (() => {
            const on = add.perPlan[row.plan];
            return on?.kind === "price" ? (on.amount ?? null) : null;
          })();
    return { ...row, price: merge(row.price as Table, amounts) };
  });
  return { ...node, prices };
}

function walk(value: unknown, c: PublicCatalogue): unknown {
  if (Array.isArray(value)) {
    let out: unknown[] | null = null;
    value.forEach((v, i) => {
      const n = walk(v, c);
      if (n !== v) (out ??= [...value])[i] = n;
    });
    return out ?? value;
  }
  if (!isRecord(value)) return value;
  let node: Record<string, unknown> = value;
  if (typeof node.id === "string") {
    if ("monthly" in node && "overage" in node && "limits" in node) node = planCard(node, c);
    else if (Array.isArray(node.prices) && "label" in node) node = estimatorAddOn(node, c);
  }
  // The plans section's yearly rule ("10 months for 12"): the catalogue's, when it carries one.
  if (typeof node.annualMonthsCharged === "number" && Array.isArray(node.plans)) {
    const months = c.plans[0]?.annualMonthsCharged;
    if (Number.isInteger(months) && months !== node.annualMonthsCharged)
      node = { ...node, annualMonthsCharged: months };
  }
  let out: Record<string, unknown> | null = null;
  for (const [k, v] of Object.entries(node)) {
    let n = walk(v, c);
    // The estimator's "your own domain" bill line: `addOn: { label, price }`.
    if (k === "addOn" && isRecord(n) && isRecord(n.price)) {
      const price = merge(n.price as Table, ownDomainTable(c));
      if (price !== n.price) n = { ...n, price };
    }
    if (n !== v) (out ??= { ...node })[k] = n;
  }
  return out ?? node;
}

/**
 * `doc` with its price tables taken from the catalogue. The same object when nothing differs (so
 * while the endpoint serves the price book in code, a document comes back untouched).
 */
export function applyCatalogue<T>(doc: T, catalogue: PublicCatalogue | null): T {
  return catalogue ? (walk(doc, catalogue) as T) : doc;
}

const reportedTokens = new Set<string>();

/**
 * `doc` with its price TOKENS filled (`lib/marketing/prices/tokens.ts`), then its plan-value tokens
 * (`lib/marketing/prices/plan-tokens.ts`): from the catalogue when the
 * endpoint answers, from the price book in code when it does not, in the currency a server render of
 * `locale` opens in (the visitor's own choice, cookie or country, replaces it on the client, as for
 * the plan cards). Run after translation: a dictionary entry carries the same token as its English
 * key. A token nothing carries prints nothing and is logged once; `scripts/prices-in-content.test.mjs`
 * keeps that from shipping.
 */
export async function withPriceTokens<T>(doc: T, locale: string): Promise<T> {
  const { catalogue } = await getCatalogue();
  const priced = resolvePrices(doc, {
    currency: defaultCurrencyFor(locale),
    table: priceTable(catalogue),
    onMissing: (key) => {
      if (reportedTokens.has(key)) return;
      reportedTokens.add(key);
      console.error(`[prices] no price for token "${key}"; its amount is left out`);
    },
  });
  // The plan values (`{{plan:…}}`: trial days, limits, fees, founding terms), from the same read.
  return resolvePlanValues(priced, {
    locale,
    table: planValueTable(catalogue),
    onMissing: (key) => {
      if (reportedTokens.has(`plan:${key}`)) return;
      reportedTokens.add(`plan:${key}`);
      console.error(`[prices] no plan value for token "${key}"; it is left out`);
    },
  });
}

/**
 * `doc` with its plan-value tokens alone filled (`{{plan:…}}`): for the documents that carry no
 * price, such as the navigation ("Start {{plan:trial.days}}-day free trial").
 */
export async function withPlanValues<T>(doc: T, locale: string): Promise<T> {
  const { catalogue } = await getCatalogue();
  return resolvePlanValues(doc, {
    locale,
    table: planValueTable(catalogue),
    onMissing: (key) => {
      if (reportedTokens.has(`plan:${key}`)) return;
      reportedTokens.add(`plan:${key}`);
      console.error(`[prices] no plan value for token "${key}"; it is left out`);
    },
  });
}

/** The loader's hook: `doc` with the catalogue's prices when the endpoint answers, else as it is. */
export async function withCatalogue<T>(doc: T): Promise<T> {
  const { catalogue } = await getCatalogue();
  return applyCatalogue(doc, catalogue);
}
