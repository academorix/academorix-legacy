/**
 * The Apps store home's facts (ACA-2603): which apps each shelf holds, the status of each and the
 * price an add-on is sold at on a plan, all read from the product's catalogue. The page's words are
 * content (`appsStoreHome`); nothing here is a word, a rating, a "popular" flag or an install count
 * (the catalogue holds none, so none is shown).
 *
 * Sources, in the order a status is decided:
 *   - connections: the integrations directory (`INTEGRATION_DIRECTORY`: the product's own catalogue
 *     `INTEGRATIONS` in `@academorix/domain`, plus the providers named elsewhere in the code), its
 *     status (Live or Coming) and its price kind (free to connect, included, or an add-on);
 *   - add-ons: the price book (`ADD_ONS`) for whether and how an add-on is sold on a plan, and the
 *     landing's add-on status (`statusOf`: the Ops status record when the website endpoint answers,
 *     then the owner's Live list, then the price book's `launchState`). An add-on is an app of the
 *     store when the shared category list files it (`STORE_CATEGORY_OF_ADD_ON`);
 *   - then the app's pilot switch (`pilotFlag` of its row in `lib/apps-store/catalogue-source.ts`,
 *     a key of `@academorix/api` `FLAG_CATALOGUE`): wherever it is off, the app is Coming, whatever
 *     the answer before it (an Ops chip included). `addOnStatus` and `connectionStatus` are the
 *     store's one status source (CTO ruling 3): the shelves, the catalogue generator
 *     (`lib/apps-store/store-status.ts`) and the tests all read them, for the environment the page
 *     is served in (`storeEnv`), so a Coming app never sits on a priced shelf.
 *
 * The shelves:
 *   - free to connect: Live connections an academy connects for free (the provider bills it);
 *   - add-ons on your invoice: add-ons of the store sold at a price on the chosen plan;
 *   - coming because academies asked: Coming connections and Coming add-ons.
 *
 * Prices are price-book keys (`addon.<id>.<plan>[.setup|.unit]`), filled by the landing's one money
 * function through the price table (`lib/marketing/prices`): integer minor units in, "AED 29.00" out.
 *
 * It sits beside the content loader because it reads the add-on statuses the landing's add-on pages
 * use (`docs/land/addons-prices.ts`); routes and components read it from here, never the snapshot.
 */
import {
  FLAG_CATALOGUE,
  isFlagKey,
  layerFlags,
  resolveAppEnv,
  type AppEnv,
  type OverrideMap,
} from "@academorix/api";
import { ADD_ON_IDS, STORE_CATEGORY_OF_ADD_ON, type AppStoreCategoryId } from "@academorix/domain";

import {
  INTEGRATION_DIRECTORY,
  type IntegrationEntry,
} from "../../../components/land/sections/integrations/catalogue";
import type { StoreAppRef } from "../../apps-store/catalogue-model";
import { STORE_APP_SOURCES } from "../../apps-store/catalogue-source";
import {
  ADDON_OF,
  ADDON_SLUGS,
  addOnChipKey,
  statusOf,
  type AddOnSlug,
} from "./docs/land/addons-prices";
import type { AppsStorePriceLine } from "./schema";
import { ADD_ONS, type AcademyPlanId, type AddOnId } from "../plan-facts";
import { resolveText, type PriceContext } from "../prices/resolve";
import { price } from "../prices/tokens";

/** What the store says about an app's availability. */
export type StoreStatus = "live" | "beta" | "coming";

/** The Ops status record (`GET /website/public/status`): chip key → status. */
export type StatusRecord = ReadonlyMap<string, "live" | "beta_invite" | "coming">;

/** A provider an academy connects (Stripe, Unifonic, Google Calendar …). */
export interface StoreConnection {
  kind: "connection";
  /** The directory's slug (`stripe`, `google-calendar`). */
  id: string;
  /** The provider's product name (never translated). */
  name: string;
  status: StoreStatus;
}

/** An add-on of the price book that is an app of the store. */
export interface StoreAddOn {
  kind: "addOn";
  id: AddOnId;
  category: AppStoreCategoryId;
  status: StoreStatus;
}

export type StoreEntry = StoreConnection | StoreAddOn;

export interface StoreShelves {
  free: StoreConnection[];
  addOns: StoreAddOn[];
  coming: StoreEntry[];
}

/** Every price-line pattern the content must carry, one per shape of the price book. */
export const APPS_STORE_PRICE_LINES: readonly AppsStorePriceLine[] = [
  "month",
  "monthSetup",
  "year",
  "yearSetup",
  "once",
  "employees",
  "check",
  "athlete",
];

/** The add-ons of the store, in the price book's order. */
export const STORE_ADD_ON_IDS: readonly AddOnId[] = ADD_ON_IDS.filter(
  (id) => STORE_CATEGORY_OF_ADD_ON[id] !== null,
);

/** How content names an add-on: the price book's id with hyphens (`white-label`). */
export const addOnKey = (id: AddOnId): string => id.replaceAll("_", "-");

/** The landing's add-on page of a price-book add-on, where one exists. */
export function slugOfAddOn(id: AddOnId): AddOnSlug | null {
  return ADDON_SLUGS.find((slug) => ADDON_OF[slug] === id) ?? null;
}

const fromShip = (s: "shipped" | "beta" | "coming"): StoreStatus => (s === "shipped" ? "live" : s);

/** Where the store is read: the environment, and the flag catalogue's global overrides if known. */
export interface StoreAt {
  env: AppEnv;
  /** The flag catalogue's global overrides (`config`'s global layer), when the reader has them. */
  flagOverrides?: OverrideMap | null;
}

/** The app-environment variables a build or a server carries (either may be missing). */
export interface StoreEnvVars {
  ACADEMORIX_APP_ENV?: string | undefined;
  NEXT_PUBLIC_APP_ENV?: string | undefined;
}

const ENV_CAUTION: readonly AppEnv[] = ["production", "staging", "development"];

/**
 * The environment the store is served in, from both app-environment variables: the more careful
 * of the two (production over staging over development), so a build that names production in
 * either one never shows an app its switch holds back.
 */
export function storeEnv(vars: StoreEnvVars): AppEnv {
  const named = [resolveAppEnv(vars.ACADEMORIX_APP_ENV), resolveAppEnv(vars.NEXT_PUBLIC_APP_ENV)];
  return ENV_CAUTION.find((env) => named.includes(env)) ?? "development";
}

/** The switch's value in an environment: the catalogue default, then the global override. */
export function pilotFlagOn(
  key: string,
  env: AppEnv,
  overrides: OverrideMap | null = null,
): boolean {
  if (!isFlagKey(key)) return false;
  const values = layerFlags(FLAG_CATALOGUE, env, overrides ? { global: overrides } : {});
  return values[key] === true;
}

const sameApp = (a: StoreAppRef, b: StoreAppRef): boolean =>
  a.kind === "connection"
    ? b.kind === "connection" && a.slug === b.slug
    : b.kind === "addOn" && a.id === b.id;

/** The pilot switch the store's catalogue names for an app (its row's `pilotFlag`), or null. */
export function pilotSwitchOf(ref: StoreAppRef): string | null {
  return STORE_APP_SOURCES.find((s) => sameApp(s.ref, ref))?.pilotFlag ?? null;
}

/** Whether the app's switch holds it back where the store is read. */
function heldBySwitch(ref: StoreAppRef, at: StoreAt): boolean {
  const key = pilotSwitchOf(ref);
  return key !== null && !pilotFlagOn(key, at.env, at.flagOverrides ?? null);
}

/**
 * The landing's own answer for an add-on, before its switch: the add-on page's status (Ops record
 * first) for an add-on with a page, else the price book's launch state. `null`: unlisted.
 */
export function addOnLandingStatus(id: AddOnId, record: StatusRecord | null): StoreStatus | null {
  const state = ADD_ONS[id].launchState;
  const slug = slugOfAddOn(id);
  if (slug) {
    const fallback = state === "live" ? "live" : "coming";
    return fromShip(statusOf(slug, fallback, record?.get(addOnChipKey(slug)) ?? null));
  }
  if (state === "live") return "live";
  if (state === "soon" || state === "after_launch") return "coming";
  return null;
}

/** The landing's own answer for a provider, before its switch: the directory's Live or Coming. */
export const connectionLandingStatus = (e: IntegrationEntry): StoreStatus =>
  e.status === "live" ? "live" : "coming";

/**
 * An add-on's status where the store is read: the landing's answer, then its pilot switch
 * (Coming wherever the switch is off). `null`: unlisted, never shown.
 */
export function addOnStatus(
  id: AddOnId,
  record: StatusRecord | null,
  at: StoreAt,
): StoreStatus | null {
  const landing = addOnLandingStatus(id, record);
  if (landing === null) return null;
  return heldBySwitch({ kind: "addOn", id }, at) ? "coming" : landing;
}

/** A provider's status where the store is read: the directory's, then its pilot switch. */
export function connectionStatus(e: IntegrationEntry, at: StoreAt): StoreStatus {
  return heldBySwitch({ kind: "connection", slug: e.slug }, at)
    ? "coming"
    : connectionLandingStatus(e);
}

const connection = (e: IntegrationEntry, status: StoreStatus): StoreConnection => ({
  kind: "connection",
  id: e.slug,
  name: e.name,
  status,
});

/**
 * The three shelves where the store is read, from the catalogue (and the Ops record when the
 * endpoint answered): an app its switch holds back is on the Coming shelf, never priced.
 */
export function storeShelves(record: StatusRecord | null, at: StoreAt): StoreShelves {
  const addOns: StoreAddOn[] = [];
  for (const id of STORE_ADD_ON_IDS) {
    const category = STORE_CATEGORY_OF_ADD_ON[id];
    const status = addOnStatus(id, record, at);
    if (category === null || status === null) continue;
    addOns.push({ kind: "addOn", id, category, status });
  }
  const connections = INTEGRATION_DIRECTORY.map((e) => ({
    free: e.price.kind === "free",
    entry: connection(e, connectionStatus(e, at)),
  }));
  return {
    free: connections.filter((c) => c.free && c.entry.status === "live").map((c) => c.entry),
    addOns: addOns.filter((a) => a.status !== "coming"),
    coming: [
      ...connections.filter((c) => c.entry.status === "coming").map((c) => c.entry),
      ...addOns.filter((a) => a.status === "coming"),
    ],
  };
}

/** The price-book keys of one price line (`addon.<id>.<plan>[.setup|.unit]`) and its count. */
export interface PriceLineParts {
  line: AppsStorePriceLine;
  price?: string;
  setup?: string;
  unit?: string;
  count?: number;
}

/** The unit meters the store can name (a new meter needs its pattern first). */
const UNIT_LINE: Readonly<Record<string, AppsStorePriceLine>> = {
  "payroll.employees": "employees",
  "wearables.connected_athletes": "athlete",
};

/**
 * How an add-on is sold on a plan, as a price line: null when the plan does not sell it at a price
 * (included, agreed in a contract, or not sold), or when the price book holds a shape the store
 * has no pattern for (the test fails on that first).
 */
export function addOnPriceLine(id: AddOnId, plan: AcademyPlanId): PriceLineParts | null {
  const def = ADD_ONS[id];
  const on = def.perPlan[plan];
  if (on.kind !== "price") return null;
  const key = (part?: "setup" | "unit") => `addon.${id}.${plan}${part ? `.${part}` : ""}`;
  const flat = on.amount.AED > 0;
  if (def.billing === "one_off") return flat ? { line: "once", price: key() } : null;
  if (def.billing === "year") {
    if (!flat) return null;
    return on.setup
      ? { line: "yearSetup", price: key(), setup: key("setup") }
      : { line: "year", price: key() };
  }
  if (def.billing === "per_event") return on.perUnit ? { line: "check", unit: key("unit") } : null;
  if (def.billing === "per_unit_month") {
    const line = def.unitMeter ? UNIT_LINE[def.unitMeter] : undefined;
    return on.perUnit && line === "athlete" && !flat ? { line, unit: key("unit") } : null;
  }
  if (on.includedUnits && on.perUnit) {
    const line = def.unitMeter ? UNIT_LINE[def.unitMeter] : undefined;
    return line === "employees" && flat
      ? { line, price: key(), unit: key("unit"), count: on.includedUnits }
      : null;
  }
  if (!flat) return null;
  return on.setup
    ? { line: "monthSetup", price: key(), setup: key("setup") }
    : { line: "month", price: key() };
}

/** The add-ons of a shelf that a plan sells at a price, each with its line. */
export function pricedOn(
  addOns: readonly StoreAddOn[],
  plan: AcademyPlanId,
): { addOn: StoreAddOn; parts: PriceLineParts }[] {
  const out: { addOn: StoreAddOn; parts: PriceLineParts }[] = [];
  for (const addOn of addOns) {
    const parts = addOnPriceLine(addOn.id, plan);
    if (parts) out.push({ addOn, parts });
  }
  return out;
}

/**
 * A price line in words: the content's pattern with `{price}`, `{setup}` and `{unit}` as price
 * tokens and `{count}` in Latin digits, then filled from the price table in the context's
 * currency (the book's AED when a price lacks it; a missing amount is left out, never guessed).
 */
export function priceLineText(pattern: string, parts: PriceLineParts, ctx: PriceContext): string {
  const values: Record<string, string> = {};
  if (parts.price) values.price = price(parts.price);
  if (parts.setup) values.setup = price(parts.setup);
  if (parts.unit) values.unit = price(parts.unit);
  if (parts.count !== undefined) values.count = new Intl.NumberFormat("en-US").format(parts.count);
  const tokens = pattern.replace(/\{(price|setup|unit|count)\}/g, (m, k: string) => values[k] ?? m);
  return resolveText(tokens, ctx);
}
