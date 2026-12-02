/**
 * The facts of the landing's Apps page (ACA-2608; boards AppsStoreLanding, Dark and Phone P1-P2;
 * apps/academorix/docs/src/internal/standards/ui.md "Landing Apps page"): the app shelf and its total, the search card's results,
 * the price-by-plan card's rows, the request card's price, the works-with strip, the band's counts
 * and the store's address. Pure, so the page and the tests read the same functions; every fact is the
 * catalogue's for the environment the page is served in (`storePageApps`; an app's status and offers
 * there through `storeAvailabilityIn`, the one status source, and the price book through `storeFact`
 * and the price table), every word is content. The page hands in the store kit's `factSource`, so the
 * page and the store read one answer per app (an app its pilot switch holds back is Coming).
 *
 * Money: each amount is the price table's integer minor units for its price-book key
 * (`addon.<id>.<plan>`), the total is the sum of those minor units in ONE currency (the visitor's
 * when every amount has it, else the book's AED, `currencyFor`), and both are printed by the landing's
 * one money function. Nothing is typed, rounded or converted here.
 */
import type { AppEnv } from "@academorix/api";
import { APP_STORE_CATEGORIES } from "@academorix/domain";

import { PROVIDER_MARKS } from "../../components/land/kit/provider-marks";
import type { AppsLandingShelfApp } from "../../constants/marketing/content/schema";
import {
  storeFact,
  type PriceLineParts,
  type StoreFact,
  type StoreFactSource,
  type StoreStatus,
} from "../../constants/marketing/content/apps-store.constant";
import type { AcademyPlanId } from "../marketing/plan-facts.function";
import { priceText } from "../../constants/marketing/prices/money.constant";
import { currencyFor, type PriceContext } from "../../constants/marketing/prices/resolve.constant";
import { planRows, type PlanRow } from "./app-page.function";
import type { StoreAppEntry } from "./catalogue-model.function";
import { storeListedApps } from "./category.function";
import {
  STORE_HOME_HREF,
  resolveStoreLink,
  storeHostName,
  storeOpen,
  storeOrigin,
} from "./hosts.function.mjs";
import { searchStore, type StoreSearchHit, type StoreSearchIndex } from "./search.function";

/** The search card shows at most this many results under its field. */
export const LANDING_SEARCH_MAX = 2;

/**
 * What the store can say about an app where the page is served: its status and offers there and its
 * requirements (the store kit's `factSource`; `storeFactSourceIn` for an environment).
 */
export type FactSourceOf = (entry: StoreAppEntry) => StoreFactSource;

/** One tile of the shelf: the app, its status, whether it is drawn on, and its fact on the plan. */
export interface ShelfTile {
  entry: StoreAppEntry;
  status: StoreStatus;
  /** Drawn switched on: the content asked for it and the app is not Coming. */
  on: boolean;
  /** The catalogue's answer for the shelf's plan; null for a Coming app (never a price). */
  fact: StoreFact | null;
}

/**
 * The shelf's tiles in the content's order: an id the catalogue does not list, or a repeated one, is
 * left out; a Coming app keeps its tile, is never drawn on and carries no fact (so no price).
 */
export function landingShelf(
  apps: readonly AppsLandingShelfApp[],
  entries: readonly StoreAppEntry[],
  sourceOf: FactSourceOf,
  plan: AcademyPlanId,
): ShelfTile[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const seen = new Set<string>();
  const tiles: ShelfTile[] = [];
  for (const app of apps) {
    const entry = byId.get(app.app);
    if (!entry || seen.has(app.app)) continue;
    seen.add(app.app);
    const source = sourceOf(entry);
    const status = source.availability.status;
    const coming = status === "coming";
    tiles.push({
      entry,
      status,
      on: app.on === true && !coming,
      fact: coming ? null : storeFact(source, plan),
    });
  }
  return tiles;
}

/** One line of the shelf's total: the app and its amount in minor units. */
export interface ShelfLine {
  id: string;
  /** The price table's key (`addon.own_domain.pro`). */
  key: string;
  minor: number;
}

export interface ShelfTotal {
  /** The one currency every line and the total are in. */
  currency: string;
  lines: ShelfLine[];
  /** The sum of the lines' minor units. */
  minor: number;
}

/** A switched-on tile that the total sums: a flat monthly price on the plan, from the price book. */
function summedKey(tile: ShelfTile): string | null {
  if (!tile.on || tile.fact?.kind !== "price") return null;
  const parts: PriceLineParts = tile.fact.parts;
  return parts.line === "month" && parts.price ? parts.price : null;
}

/**
 * The shelf's total: every switched-on Live or Beta app priced at a flat monthly price on the plan,
 * each amount from the price table, summed in integer minor units in one currency. Null when nothing
 * switched on is priced, or when no currency carries every amount (never guessed).
 */
export function shelfTotal(tiles: readonly ShelfTile[], ctx: PriceContext): ShelfTotal | null {
  const keyed = tiles.flatMap((t) => {
    const key = summedKey(t);
    return key ? [{ id: t.entry.id, key }] : [];
  });
  if (keyed.length === 0) return null;
  const currency = currencyFor(
    keyed.map((k) => k.key),
    ctx,
  );
  if (currency === null) return null;
  const lines: ShelfLine[] = [];
  for (const k of keyed) {
    const minor = ctx.table[k.key]?.[currency];
    if (minor === undefined) return null;
    lines.push({ ...k, minor });
  }
  return { currency, lines, minor: lines.reduce((sum, l) => sum + l.minor, 0) };
}

/** An amount of the shelf in words, through the landing's one money function ("AED 29.00"). */
export const shelfAmount = (minor: number, currency: string): string => priceText(minor, currency);

/** The search card's results: the store's own search over the catalogue index, best first. */
export function landingSearch(
  index: StoreSearchIndex,
  query: string,
): { hits: StoreSearchHit[]; count: number } {
  const result = searchStore(index, query);
  return { hits: result.hits.slice(0, LANDING_SEARCH_MAX), count: result.hits.length };
}

/**
 * The price-by-plan card's rows: each plan of the price book that has the app (a price line,
 * included, free to connect, or a contract, which never shows an amount), in plan order. A plan that
 * does not sell it is left out; a Coming app has no rows (it never shows a price).
 */
export function landingPlanRows(source: StoreFactSource): PlanRow[] {
  return (planRows(source) ?? []).filter((r) => r.kind !== "notSold");
}

/**
 * The request card's price: the app's price line on the plan, only for a Live or Beta app sold at a
 * price there (an included, free, contract or Coming app has no request to approve a price for).
 */
export function requestPrice(source: StoreFactSource, plan: AcademyPlanId): PriceLineParts | null {
  const fact = storeFact(source, plan);
  return fact?.kind === "price" ? fact.parts : null;
}

/**
 * The works-with strip: every Live connection of the catalogue that has an approved mark
 * (`provider-marks.ts`), in the catalogue's order. Never a hand-written list.
 */
export function landingPartners(
  entries: readonly StoreAppEntry[],
  sourceOf: FactSourceOf,
): StoreAppEntry[] {
  return entries.filter(
    (e) =>
      e.ref.kind === "connection" &&
      e.icon.kind === "mark" &&
      Object.hasOwn(PROVIDER_MARKS, e.icon.partner) &&
      sourceOf(e).availability.status === "live",
  );
}

/**
 * The band's counts: the apps the store lists in the environment (the store home's "All apps"
 * number, `storeListedApps`) and the shared list's categories. Read without the store's words, so
 * the band never says "0 apps" when the store's page document is missing.
 */
export function landingCounts(
  entries: readonly StoreAppEntry[],
  env: AppEnv,
): { apps: number; categories: number } {
  return {
    apps: storeListedApps(entries, env).length,
    categories: APP_STORE_CATEGORIES.length,
  };
}

/** The build's view of the store: whether it serves, and its origin. */
export interface StoreBuild {
  /** `NEXT_PUBLIC_APP_ENV`. */
  appEnv: string | undefined;
  /** `NEXT_PUBLIC_APPS_STORE_URL`. */
  storeUrl: string | undefined;
}

/**
 * The store's home for a page in `locale`, and the host name to show under the band's button; both
 * null where the store does not serve (production while `APPS_STORE_IN_PRODUCTION` is off), so the
 * page draws no link to an address that answers 404. The host is null without a store origin (dev,
 * previews: the store is `/store` on the landing's host).
 */
export function landingStore(
  locale: string,
  defaultLocale: string,
  build: StoreBuild,
): { href: string | null; host: string | null } {
  const prefix = locale === defaultLocale ? "" : `/${locale}`;
  const origin = storeOrigin(build.storeUrl);
  const href = resolveStoreLink(STORE_HOME_HREF, prefix, origin, storeOpen(build.appEnv));
  return { href, host: href ? storeHostName(origin) : null };
}
