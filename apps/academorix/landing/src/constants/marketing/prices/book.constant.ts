/**
 * The price table behind the tokens: every price key (`./tokens.constant.ts`) with its amount in each
 * currency, in integer minor units.
 *
 * Two layers, in this order:
 *   1. `codePriceTable()`: the price book in code (`@academorix/domain`: the price book versions for
 *      the plans, the pricing catalogue for add-ons, usage prices, packs and the founding offer).
 *      It is the fallback and what the endpoint serves while the flag
 *      `billing.catalogue.fromRecord` is off.
 *   2. `overlayCatalogue(table, catalogue)`: what the public catalogue (`GET /website/public/catalogue`,
 *      `src/constants/website/catalogue.constant.ts`) says, key by key. Once Ops approves a catalogue version its amounts
 *      win; a key the catalogue does not carry keeps the code's amount.
 *
 * A currency a price does not carry (the catalogue authors add-ons in AED, SAR and USD only) is
 * simply absent: `resolve.ts` then prints the price in the book's own currency (AED), with its code,
 * and never converts or guesses.
 */
import {
  ACADEMY_PLAN_IDS,
  ADD_ONS,
  FOUNDING_OFFER_DEFAULTS,
  FOUNDING_OFFER_KEY,
  METERS,
  PACKS,
  PLAN_CATALOGUE,
  SIDEKICK_PACKS,
  VIDEO_PACKS,
  priceBookVersionAt,
  quotableVersionAt,
  quotedMonthlyMinor,
  type AcademyPlanId,
} from "../../../functions/marketing/plan-facts.function";
import type { AmountsWire, PublicCatalogue } from "@academorix/api";

import { exampleLines } from "./example.constant";
import { PRICE_CURRENCIES } from "./currency.constant";

/** key → currency → minor units. */
export type PriceTable = Record<string, Record<string, number>>;

/**
 * What a price token of an add-on that is not on sale prints instead of an amount (English; the
 * loader passes the visitor's language, `resolve.ts`). CTO 28 Nov: the Ads connector is off sale
 * until it connects something.
 */
export const NOT_ON_SALE_TEXT = "Not on sale yet";

/**
 * True for a price key of an add-on that is not on sale (`addon.<id>.…` whose launch state in the
 * price book is anything but `live`: Coming, or never shown). The resolver prints
 * `NOT_ON_SALE_TEXT` for every such token, whatever the table, the catalogue or a Studio copy of a
 * document holds, so no surface can quote a price for it.
 */
export function isOffSaleKey(key: string): boolean {
  const id = /^addon\.([a-z_]+)\./.exec(key)?.[1];
  if (id === undefined) return false;
  const def = Object.entries(ADD_ONS).find(([k]) => k === id)?.[1];
  return def !== undefined && def.launchState !== "live";
}

const GULF = ["AED", "SAR", "QAR", "KWD", "BHD", "OMR"] as const;

function plansFromBook(table: PriceTable, at: Date) {
  for (const plan of ACADEMY_PLAN_IDS as readonly AcademyPlanId[]) {
    const month: Record<string, number> = {};
    for (const currency of PRICE_CURRENCIES) {
      const version =
        quotableVersionAt(at, "high", currency)?.version ??
        (currency === "USD" ? null : priceBookVersionAt(at).version);
      const minor =
        version === null ? null : quotedMonthlyMinor({ book: "high", version, currency }, plan);
      // USD from the catalogue's own table only while no price book version authors it.
      if (minor !== null) month[currency] = minor;
      else if (currency === "USD") month.USD = PLAN_CATALOGUE[plan].monthly.USD;
    }
    table[`plan.${plan}.month`] = month;
    table[`plan.${plan}.overage`] = { ...PLAN_CATALOGUE[plan].athleteOverage };
  }
}

function addOnsFromBook(table: PriceTable) {
  for (const [id, def] of Object.entries(ADD_ONS)) {
    for (const plan of ACADEMY_PLAN_IDS as readonly AcademyPlanId[]) {
      const on = def.perPlan[plan];
      if (on.kind === "price") {
        table[`addon.${id}.${plan}`] = { ...on.amount };
        if (on.setup) table[`addon.${id}.${plan}.setup`] = { ...on.setup };
      }
      if ((on.kind === "price" || on.kind === "included") && on.perUnit)
        table[`addon.${id}.${plan}.unit`] = { ...on.perUnit };
    }
  }
}

function usageFromBook(table: PriceTable) {
  for (const [key, meter] of Object.entries(METERS))
    if (meter.overage) table[`meter.${key}`] = { ...meter.overage };
  for (const [id, pack] of Object.entries(PACKS)) table[`pack.${id}`] = { ...pack.prices };
  for (const [id, pack] of Object.entries(SIDEKICK_PACKS)) table[`pack.${id}`] = { ...pack.prices };
  for (const [id, pack] of Object.entries(VIDEO_PACKS)) table[`pack.${id}`] = { ...pack.prices };
}

/**
 * The founding offer (ACA-2135): its monthly price during the offer (0 while it is free; never
 * shown on a page) and its plan's list price, the price charged after the free months.
 */
function foundingFromBook(table: PriceTable) {
  const offer = FOUNDING_OFFER_DEFAULTS;
  const month: Record<string, number> = {};
  const list: Record<string, number> = {};
  for (const currency of GULF) {
    month[currency] = offer.monthlyPriceMinor;
    const listed = table[`plan.${offer.plan}.month`]?.[currency];
    if (listed !== undefined) list[currency] = listed;
  }
  table[`founding.${FOUNDING_OFFER_KEY}.month`] = month;
  table[`founding.${FOUNDING_OFFER_KEY}.list`] = list;
}

function exampleFromBook(table: PriceTable) {
  const names = Object.keys(exampleLines("AED"));
  for (const name of names) table[`example.${name}`] = {};
  for (const currency of ["AED", "SAR", "USD"] as const) {
    const lines = exampleLines(currency);
    for (const name of names) table[`example.${name}`]![currency] = lines[name]!;
  }
}

/** The price book in code, as a price table (quoted `at` the given moment; now by default). */
export function codePriceTable(at: Date = new Date()): PriceTable {
  const table: PriceTable = {};
  plansFromBook(table, at);
  addOnsFromBook(table);
  usageFromBook(table);
  foundingFromBook(table);
  exampleFromBook(table);
  return table;
}

const minors = (amounts: AmountsWire | null | undefined): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [currency, a] of Object.entries(amounts ?? {}))
    if (a && Number.isFinite(a.amountMinor)) out[currency] = a.amountMinor;
  return out;
};

/** `base` with the public catalogue's amounts laid over it, key by key (a key it lacks stays). */
export function overlayCatalogue(base: PriceTable, c: PublicCatalogue | null): PriceTable {
  if (!c) return base;
  const table: PriceTable = { ...base };
  const put = (key: string, amounts: AmountsWire | null | undefined) => {
    const next = minors(amounts);
    if (Object.keys(next).length) table[key] = { ...table[key], ...next };
  };
  for (const plan of c.plans) {
    put(`plan.${plan.id}.month`, plan.monthly);
    put(`plan.${plan.id}.overage`, plan.athleteOverage);
  }
  for (const add of c.addOns)
    for (const [plan, on] of Object.entries(add.perPlan)) {
      if (on.kind === "price") put(`addon.${add.id}.${plan}`, on.amount);
      if (on.setup) put(`addon.${add.id}.${plan}.setup`, on.setup);
      if (on.perUnit) put(`addon.${add.id}.${plan}.unit`, on.perUnit);
    }
  for (const u of c.usage) put(`meter.${u.key}`, u.overage);
  for (const p of c.packs) put(`pack.${p.id}`, p.prices);
  for (const offer of c.foundingOffers) {
    put(`founding.${offer.key}.month`, offer.monthly);
    put(`founding.${offer.key}.list`, offer.list);
  }
  return table;
}

let memo: { at: number; table: PriceTable } | null = null;

/**
 * The table a render uses: the code price book (memoised for a minute, the catalogue's own cache
 * time), with the public catalogue over it when it answered.
 */
export function priceTable(catalogue: PublicCatalogue | null, at?: Date): PriceTable {
  if (at) return overlayCatalogue(codePriceTable(at), catalogue);
  const now = Date.now();
  if (!memo || now - memo.at > 60_000) memo = { at: now, table: codePriceTable() };
  return overlayCatalogue(memo.table, catalogue);
}
