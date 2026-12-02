/**
 * The facts of the Apps store's category page (ACA-2604; board AppsStoreCategory, apps/academorix/docs/src/internal/standards/ui.md
 * "Category page"): which apps a category lists, the partners they work with (the works-with
 * filter), what each costs on a plan (the price filter and sort), the banner's fact chips and the
 * apps of other categories that also serve it. Pure, so the page, the filter and the tests read the
 * same functions; every fact is the catalogue's for the environment the page is served in
 * (`storePageApps`, the one status source through `storeAvailabilityIn`, the price book through
 * `storeFact`), every word is content.
 *
 * The works-with filter is the store's side of the console's capability providers
 * (`capabilityProviders`, apps-model.ts: for a capability, the apps that provide it): here, for each
 * partner the category's apps work with, the apps it powers, plus our own option ("Academorix's
 * account") for the apps we run ourselves, which need no outside account.
 *
 * Nothing here ranks an app: the order is A to Z in the page's language, or free first and then A to
 * Z, and a filter only hides cards. No rating, "popular" flag or install count exists to sort by.
 */
import type { AppEnv } from "@academorix/api";
import { ACADEMY_PLAN_IDS, type AcademyPlanId, type AppStoreCategoryId } from "@academorix/domain";

import {
  storeFact,
  type StoreFactSource,
  type StoreStatus,
} from "../../constants/marketing/content/apps-store.constant";
import { storeAvailabilityIn } from "./catalogue.function";
import type { StoreAppEntry } from "./catalogue-model.function";

/** What an app costs on a plan, as the price filter reads it. */
export type StorePriceKind = "free" | "paid" | "none";

/** The works-with filter's own option: the apps we run ourselves, on Academorix's account. */
export const OUR_ACCOUNT = "academorix";

/** The price filter's choices. */
export type PriceFilter = "any" | "free" | "paid";
export const PRICE_FILTERS: readonly PriceFilter[] = ["any", "free", "paid"];

/** The sort picker's choices: A to Z, or free first (then A to Z). Never by popularity. */
export type CategorySort = "az" | "free";
export const CATEGORY_SORTS: readonly CategorySort[] = ["az", "free"];

/** The page's filter: one works-with option (`all`, `OUR_ACCOUNT` or a partner key) and a price. */
export interface CategoryFilter {
  partner: string;
  price: PriceFilter;
}

export const NO_FILTER: CategoryFilter = { partner: "all", price: "any" };

/** One app as the filter and the sort read it: plain data, handed from the server to the browser. */
export interface CategoryItem {
  id: string;
  /** The name the card shows, for the A to Z order. */
  name: string;
  /** The partner keys it works with, in the catalogue's order. */
  partners: readonly string[];
  /** One of our own apps (an add-on): it works on Academorix's account. */
  ours: boolean;
  /** What it costs on each plan. */
  price: Readonly<Record<AcademyPlanId, StorePriceKind>>;
}

/**
 * What an app costs on a plan: a price line is paid; free to connect or included is free. A Coming
 * app has no price on any plan (its availability carries no offers).
 */
export function storePriceKind(app: StoreFactSource, plan: AcademyPlanId): StorePriceKind {
  const fact = storeFact(app, plan);
  if (fact === null || fact.kind === "needs") return "none";
  return fact.kind === "price" ? "paid" : "free";
}

/**
 * Whether the store lists an app on its pages: a Coming app always (it shows its status and never a
 * price); any other app when at least one plan has it at a price, free or included. An add-on that
 * every plan leaves to a contract (no amount anywhere, never guessed) is not listed.
 */
export function storeListed(app: StoreFactSource): boolean {
  if (app.availability.status === "coming") return true;
  return ACADEMY_PLAN_IDS.some((plan) => storePriceKind(app, plan) !== "none");
}

/**
 * An app where the page is served: the catalogue entry, its status and what its facts read (one
 * availability, so the status and the prices cannot disagree).
 */
export interface ListedApp {
  entry: StoreAppEntry;
  status: StoreStatus;
  source: StoreFactSource;
}

/** What a fact reads from an app in an environment: the one status source and the price book. */
export const storeFactSourceIn = (entry: StoreAppEntry, env: AppEnv): StoreFactSource => ({
  availability: storeAvailabilityIn(entry, env),
  requirements: entry.requirements,
});

/**
 * The apps the store lists in an environment, in the catalogue's order, each with its status there
 * (an app its pilot switch holds back is Coming: listed, never priced).
 */
export function storeListedApps(apps: readonly StoreAppEntry[], env: AppEnv): ListedApp[] {
  return apps.flatMap((entry) => {
    const source = storeFactSourceIn(entry, env);
    return storeListed(source) ? [{ entry, status: source.availability.status, source }] : [];
  });
}

/** The listed apps the catalogue files in one category, in the store's order. */
export function categoryApps(
  listed: readonly ListedApp[],
  category: AppStoreCategoryId,
): ListedApp[] {
  return listed.filter((a) => a.entry.category === category);
}

/** The partners an app works with: every partner of its works-with line (a provider names itself). */
export const appPartners = (entry: StoreAppEntry): string[] => entry.worksWith.map((p) => p.key);

/** One app of ours (an add-on of the price book) runs on Academorix's account. */
export const onOurAccount = (entry: StoreAppEntry): boolean => entry.ref.kind === "addOn";

/** One app as the filter reads it. `name` is the card's name in the page's language. */
export function categoryItem(app: ListedApp, name: string): CategoryItem {
  const price: Record<AcademyPlanId, StorePriceKind> = {
    starter: "none",
    pro: "none",
    business: "none",
    enterprise: "none",
  };
  for (const plan of ACADEMY_PLAN_IDS) price[plan] = storePriceKind(app.source, plan);
  return {
    id: app.entry.id,
    name,
    partners: appPartners(app.entry),
    ours: onOurAccount(app.entry),
    price,
  };
}

/** One choice of the works-with filter: our own account or a partner, and the apps it powers. */
export interface WorksWithOption {
  key: string;
  /** A partner's product name (never translated); empty for our own account (content names it). */
  name: string;
  /** A partner with an approved mark in `provider-marks.ts`. */
  mark: boolean;
  /** The ids of the apps it powers, in the store's order. */
  apps: readonly string[];
}

/**
 * The works-with filter's choices for a category: our own account first when an app of ours is
 * listed, then each partner of the listed apps in the catalogue's order (an app's own order, the
 * store's order of apps). Each choice powers at least one app, so no choice ever shows nothing.
 */
export function worksWithOptions(apps: readonly ListedApp[]): WorksWithOption[] {
  const out: WorksWithOption[] = [];
  const ours = apps.filter((a) => onOurAccount(a.entry)).map((a) => a.entry.id);
  if (ours.length > 0) out.push({ key: OUR_ACCOUNT, name: "", mark: false, apps: ours });
  const byKey = new Map<string, { name: string; mark: boolean; apps: string[] }>();
  for (const app of apps) {
    for (const partner of app.entry.worksWith) {
      const known = byKey.get(partner.key);
      if (known) {
        if (!known.apps.includes(app.entry.id)) known.apps.push(app.entry.id);
      } else
        byKey.set(partner.key, { name: partner.name, mark: partner.mark, apps: [app.entry.id] });
    }
  }
  for (const [key, p] of byKey) out.push({ key, ...p });
  return out;
}

/** Whether an app shows under the filter, for the chosen plan. */
export function matchesFilter(
  item: CategoryItem,
  filter: CategoryFilter,
  plan: AcademyPlanId,
): boolean {
  const partner =
    filter.partner === "all" ||
    (filter.partner === OUR_ACCOUNT ? item.ours : item.partners.includes(filter.partner));
  const price = filter.price === "any" || item.price[plan] === filter.price;
  return partner && price;
}

const PRICE_RANK: Readonly<Record<StorePriceKind, number>> = { free: 0, paid: 1, none: 2 };

/**
 * The cards' order: A to Z in the page's language (`locale`), or free first, then paid, then the
 * apps with no price on the plan (Coming, or a plan that does not have it), each group A to Z.
 */
export function sortItems(
  items: readonly CategoryItem[],
  sort: CategorySort,
  plan: AcademyPlanId,
  locale: string,
): CategoryItem[] {
  const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  return [...items].sort((a, b) => {
    if (sort === "free") {
      const rank = PRICE_RANK[a.price[plan]] - PRICE_RANK[b.price[plan]];
      if (rank !== 0) return rank;
    }
    return collator.compare(a.name, b.name) || a.id.localeCompare(b.id);
  });
}

/** The banner's price chip on a plan: free, paid, both, or nothing to say (no price on the plan). */
export type PriceMix = "free" | "paid" | "mixed" | null;

export function priceMix(items: readonly CategoryItem[], plan: AcademyPlanId): PriceMix {
  const free = items.some((i) => i.price[plan] === "free");
  const paid = items.some((i) => i.price[plan] === "paid");
  if (free && paid) return "mixed";
  if (free) return "free";
  return paid ? "paid" : null;
}

/** The services a category's apps work with (partners only, never our own account), by name. */
export function categoryServices(options: readonly WorksWithOption[]): string[] {
  return options.filter((o) => o.key !== OUR_ACCOUNT).map((o) => o.name);
}

/**
 * "Also useful": the listed apps of the content's ids, in its order, that the catalogue files in
 * another category. An id the store does not list, or an app of this category, is left out.
 */
export function alsoUseful(
  ids: readonly string[],
  listed: readonly ListedApp[],
  category: AppStoreCategoryId,
): ListedApp[] {
  return ids.flatMap((id) => {
    const app = listed.find((a) => a.entry.id === id);
    return app && app.entry.category !== category ? [app] : [];
  });
}
