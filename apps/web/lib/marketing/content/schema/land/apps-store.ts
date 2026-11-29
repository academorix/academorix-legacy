/**
 * Section types of the Apps store at apps.academorix.com (ACA-2603), a route group of this app
 * (`app/[locale]/(apps-store)/store/`). Each is `{ _type, _key, ...fields }` extending
 * `SectionBase`; mirrored in `apps/studio/schemaTypes/sections/land/apps-store.ts` and drawn by
 * `apps/web/components/land/sections/apps-store/`.
 *
 * WORDS ONLY. Which apps a shelf holds, their status and their price never live in content: they
 * come from the product's catalogue at render time (`lib/marketing/content/apps-store.ts`: the integrations
 * directory, the price book's add-ons, the Ops status record and the public price catalogue), so
 * an edit in the Studio can never make the store say Live or quote a price the catalogue does not.
 * The words here are the shelves' titles, the category names, the status words, the add-ons'
 * names and the price-line patterns (`{price}`, `{setup}`, `{unit}`, `{count}`, filled by the page).
 */
import type { AppStoreCategoryId } from "@academorix/domain";

import type { LinkRef, SectionBase } from "../core";

/** The seven store categories: the shared list's ids (`APP_STORE_CATEGORY_IDS`, `@academorix/domain`). */
export type AppsStoreCategoryKey = AppStoreCategoryId;

/** The four plans of the price book (`ACADEMY_PLAN_IDS`). */
export type AppsStorePlanKey = "starter" | "pro" | "business" | "enterprise";

/**
 * How an add-on's price on a plan is written, one pattern per shape of the price book
 * (`addOnPriceLine` in `lib/marketing/content/apps-store.ts` picks the shape):
 *
 *   month       a flat price a month                        "{price} a month"
 *   monthSetup  a flat price a month and a set-up fee        "{price} a month, {setup} set-up once"
 *   year        a monthly price billed yearly               "{price} a month, billed yearly"
 *   yearSetup   the same with a set-up fee                  "{price} a month, billed yearly, {setup} set-up once"
 *   once        a one-off price                             "{price} once"
 *   employees   a price for some employees, then each       "{price} a month for {count} employees, then {unit} each"
 *   check       a price per check                           "{unit} a check"
 *   athlete     a price per connected athlete a month       "{unit} per connected athlete a month"
 */
export type AppsStorePriceLine =
  | "month"
  | "monthSetup"
  | "year"
  | "yearSetup"
  | "once"
  | "employees"
  | "check"
  | "athlete";

export interface AppsStoreCategoryWords {
  _key?: string;
  category: AppsStoreCategoryKey;
  /** "Reach families". */
  name: string;
  /** One line under the name: "Messages, email and reminders that reach families where they read." */
  lede: string;
}

/**
 * The words of the store's search in the ink band (ACA-2603, wave a3; boards AppsStoreHome search
 * band, AppsStoreRequest empty result). `{query}` is what was typed, `{count}` a number of apps and
 * `{name}` a partner's or service's product name; the page fills them. The search reads the
 * catalogue's index of the apps the shelves hold, so it finds an app by its name, its partner, another
 * spelling of the partner or a word for what it does. The partners offered under the field are the
 * catalogue's (`STORE_SEARCH_EXAMPLES`), named by their product names.
 */
export interface AppsStoreSearchWords {
  /** The field's name for a screen reader: "Search apps". */
  label: string;
  /** Inside the empty field: "Search apps or services, like Odoo or Meta". */
  placeholder: string;
  /** The key that focuses the field from anywhere on the page, shown as a key cap: "/". */
  key: string;
  /** Before the partners offered under the field: "Try". */
  try: string;
  /** Says what was searched: "Results for {query}". */
  results: string;
  /** Read out with it (screen readers only): "Apps found: {count}". */
  count: string;
  /** Under a result found through a partner's name: "Works with {name}". */
  worksWith: string;
  /** Under a result found through the outside service that processes its data: "Uses {name}". */
  uses: string;
  empty: {
    /** "No app works with {query} yet". */
    title: string;
    /** "Tell us what you need it for. We read every request." */
    body: string;
    /** The action that opens the request: "Request an app". */
    request: string;
    /** Clears the search and shows the whole store: "See all {count} apps". */
    seeAll: string;
  };
}

export interface AppsStoreShelfWords {
  /** "Free to connect, on every plan". */
  title: string;
  /** The line under the title: "You pay the provider for its own service." */
  note: string;
}

/**
 * `appsStoreHome` — the store home (board AppsStore F1, "Shelves under an ink band"): the store's
 * bar (Apps, Sign in, Start your trial, Book a demo), the ink band with the page title and the
 * search, the seven categories, the three shelves
 * built on facts (free to connect, add-ons on your invoice for a chosen plan, coming because
 * academies asked), the request band and the store's fine print. One section holds every word of
 * the page; the page draws it once.
 */
export interface AppsStoreHomeSection extends SectionBase {
  _type: "appsStoreHome";
  title: string;
  /** The word of the title on the lime slab; a substring of `title`. */
  titleMark?: string;
  lede: string;
  bar: {
    /** The bar's name for a screen reader: "Apps store". */
    label: string;
    /** The store's home link: "Apps". */
    home: string;
    signIn: LinkRef;
    startTrial: LinkRef;
    /** "Book a demo": the landing's demo page (the store header keeps it, CTO ruling 5). */
    bookDemo: LinkRef;
  };
  /** The search field in the ink band and its results. */
  search: AppsStoreSearchWords;
  categories: {
    title: string;
    items: AppsStoreCategoryWords[];
  };
  shelves: {
    free: AppsStoreShelfWords;
    addOns: AppsStoreShelfWords & {
      /** The plan switch's name: "Prices for". */
      planLabel: string;
      /** `{plan}`: under the shelf when the chosen plan sells none of the store's add-ons. */
      empty: string;
      /** The link that hands off to the console's app drawer (ACA-2606): "Install". */
      install: string;
      /** `{name}`: the Install link's name for a screen reader: "Install {name} in your console". */
      installNamed: string;
    };
    coming: AppsStoreShelfWords;
  };
  /** The status words, chosen by the catalogue's answer (never written per app). */
  statusWords: { live: string; beta: string; coming: string };
  /** The plans' names, in the price book's order. */
  plans: { _key?: string; plan: AppsStorePlanKey; name: string }[];
  /**
   * The store's name of each add-on of the price book that is an app of the store. `addOn` is the
   * price book's id written with hyphens (`white-label` for `white_label`, `addOnKey`).
   */
  addOnNames: { _key?: string; addOn: string; name: string }[];
  /** The price-line patterns, one per shape (see `AppsStorePriceLine`). */
  priceLines: Record<AppsStorePriceLine, string>;
  request: {
    title: string;
    body: string;
    /** "Request an app": an email to hello@ until the request dialog (ACA-2607) exists. */
    action: LinkRef;
  };
  /** The store's fine print. */
  footer: {
    /** "Works with, not endorsed by. Marks belong to their owners." */
    worksWith: string;
    /** "Prices in {{currency}}, on the invoice of the 1st." */
    prices: string;
  };
}

export type LandAppsStoreSection = AppsStoreHomeSection;
