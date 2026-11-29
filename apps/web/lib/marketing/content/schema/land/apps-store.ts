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

/**
 * The icon of a category page's rule (board AppsStoreCategory, "How these apps treat families"):
 * `shield` a consent or protection, `lock` something never carried, `log` a record kept, `eye` what
 * is read and nothing more, `key` access a person grants.
 */
export type AppsStoreRuleIcon = "shield" | "lock" | "log" | "eye" | "key";

/**
 * One rule of a category page: a fact the product enforces for the apps of the category (from the
 * catalogue's disclosures and the PII rules of AGENTS.md), never a promise the code does not keep.
 */
export interface AppsStoreCategoryRule {
  _key?: string;
  icon: AppsStoreRuleIcon;
  /** The bold line: "Promotions only to adults who said yes". */
  title: string;
  /** The muted line under it. */
  body: string;
}

/**
 * The sample message on a card's stage (board AppsStoreCategory): sample words drawn as a small
 * piece of what a family receives, hidden from assistive technology.
 *
 *   email  the sample academy's email: sender, "via Academorix", time, subject, preview, "Delivered"
 *   text   a text message: the sender name, "Text message", time, the message
 *   chat   a chat message: the sample academy, "Business account", time, the message
 */
export interface AppsStoreMessageFragment {
  kind: "email" | "text" | "chat";
  /** The sender: the sample academy, or a text's sender name ("ELITESPORT"). */
  from: string;
  /** Under the sender: "via Academorix", "Text message", "Business account". */
  via: string;
  /** "16:05". */
  time: string;
  /** The subject (`email`). */
  subject?: string;
  body: string;
  /** Under an email: "Delivered". */
  badge?: string;
}

/** A card's stage on a category page: the catalogue id of the app and its sample message. */
export interface AppsStoreCardStage {
  _key?: string;
  app: string;
  fragment: AppsStoreMessageFragment;
}

export interface AppsStoreCategoryWords {
  _key?: string;
  category: AppsStoreCategoryKey;
  /** "Reach families". */
  name: string;
  /** One line under the name: "Messages, email and reminders that reach families where they read." */
  lede: string;
  /** The category page's "Also useful" title: "Also useful for reaching families". */
  alsoTitle: string;
  /**
   * The catalogue ids of apps filed in other categories that also serve this one, in order. An id
   * the catalogue does not list, or an app of this category, is left out.
   */
  also: string[];
  /** The rules panel's title: "How these apps treat families". */
  rulesTitle: string;
  rules: AppsStoreCategoryRule[];
  /** Sample messages for the cards' stages; a card with none is drawn without a stage. */
  stages?: AppsStoreCardStage[];
}

/**
 * The category page's words (ACA-2604; boards AppsStoreCategory, Dark, Phone P1-P2). `{count}` is
 * a number of apps or services and `{name}` a partner's product name; the page fills them.
 */
export interface AppsStoreCategoryPageWords {
  /** Over the category's name: "Category". */
  eyebrow: string;
  /** The breadcrumb's name for a screen reader: "Breadcrumb". */
  crumbs: string;
  /** The header's menu of the categories: "Categories". */
  menu: string;
  facts: {
    /** "{count} apps". */
    apps: string;
    /** "Works with {count} services". */
    services: string;
    /** One partner: "Works with {name}". */
    service: string;
    /** The price mix on the chosen plan. */
    free: string;
    paid: string;
    mixed: string;
  };
  filter: {
    /** The filter row's name for a screen reader: "Filter the apps". */
    label: string;
    /** Before the chips: "Works with". */
    worksWith: string;
    all: string;
    /** Our own option: "Academorix's account". */
    ours: string;
    /** Before the segment: "Price". */
    price: string;
    any: string;
    free: string;
    paid: string;
    /** The sort picker's name and the words before the choice: "Sorted". */
    sort: string;
    sorts: { az: string; free: string };
    /** Read out after a change (screen readers only): "{count} apps shown". */
    shown: string;
    empty: { title: string; body: string; reset: string };
  };
  /** Under "Also useful": "From other categories." */
  alsoNote: string;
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
  /** Inside the header's narrower field on the other store pages: "Search apps or services". */
  placeholderShort: string;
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
  /** "Free on every plan". */
  title: string;
  /** The line under the title: "You pay the provider for its own service." */
  note: string;
}

/** What a sample row of the hero's "Your apps" fragment says about its app. */
export type AppsStoreSampleState = "on" | "connected" | "added";

/**
 * One row of the hero's "Your apps" fragment (board AppsStoreHome, the panel on the picture): a
 * sample academy's app. `app` is the catalogue id (`own-domain`, `google-calendar`); its name, tile
 * and price come from the catalogue and the price book, never from here. A row whose app is not
 * Live is left out.
 */
export interface AppsStoreSampleRow {
  _key?: string;
  app: string;
  /** The muted line under the name: the sample address or account ("portal.elitesports.example"). */
  detail: string;
  state: AppsStoreSampleState;
}

/** One line of a spotlight's fragment: a time and a line, or a sender, a time and a message. */
export interface AppsStoreFragmentRow {
  _key?: string;
  time: string;
  text: string;
  /** Written before the time in bold (the sender name of a message). */
  strong?: string;
}

/**
 * The product fragment on a spotlight's photo (board AppsStoreHome, "In the spotlight"): sample
 * words drawn as a small piece of the product. `address` is a browser window (address bar, the
 * academy with its badge, a list); `sender` is a console panel (title with its badge, a setting
 * with its action, a field with its badge, a list).
 */
export interface AppsStoreFragment {
  kind: "address" | "sender";
  /** The address bar (`address`) or the panel's title (`sender`). */
  head: string;
  /** The badge on the first row: "Verified", "On". */
  badge: string;
  /** The first row: the academy's name, or "Sent through Unifonic". */
  title: string;
  /** Under the first row (`sender`): "Your own account. Unifonic bills you directly." */
  note?: string;
  /** Beside the first row (`sender`), drawn as a link that does nothing: "Change". */
  action?: string;
  /** A setting with its value and badge (`sender`): Sender name, ELITESPORT, Approved. */
  field?: { label: string; value: string; badge: string };
  /** Over the list: "Today", "What families see". */
  listLabel: string;
  rows: AppsStoreFragmentRow[];
}

/**
 * One spotlight (board AppsStoreHome, "In the spotlight"): an app of the catalogue (`app`, its id),
 * a named adult cast member from the photo library (`photo`, a `PHOTOS` id whose entry names its
 * person; the page leaves out any other) and the words. Shown only while the app is Live.
 */
export interface AppsStoreSpotlight {
  _key?: string;
  app: string;
  photo: string;
  title: string;
  body: string;
  fragment: AppsStoreFragment;
}

/** A column of the store's footer: a title and its links. */
export interface AppsStoreFooterColumn {
  _key?: string;
  title: string;
  links: LinkRef[];
}

/**
 * `appsStoreHome` — the store home (boards AppsStoreHome P1-P2, Dark, Ar, Phone P1-P4): the store's
 * header (Apps, Request an app, the plan prices are for, the language, Sign in, Book a demo), the ink
 * band (eyebrow, title, lede, search, and the picture with a sample "Your apps" fragment), the seven
 * categories, the shelves built on facts (free on every plan, add-ons on your invoice for the chosen
 * plan, coming next), the spotlights, the partners the apps work with, the lime request slab and the
 * store's footer. One section holds every word of the page; the page draws it once.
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
    /** The store's home link beside the wordmark: "Apps". */
    home: string;
    /** The header link that opens the request: "Request an app". */
    request: string;
    /** Before the chosen plan, on the plan picker: "Prices for". */
    plan: string;
    signIn: LinkRef;
    bookDemo: LinkRef;
  };
  /** The ink band's picture and its sample fragment. */
  hero: {
    /** A scene from the photo library (`PHOTOS` id). */
    photo: string;
    /** Under the picture: "Sample academy. Your console shows your own apps." */
    caption: string;
    panel: {
      /** The breadcrumb's first step: "Apps". */
      crumb: string;
      /** "Your apps". */
      title: string;
      /** At the end of the title row: "Billed with your plan on the 1st". */
      billed: string;
      /** The price of an app that is free to connect: "Free". */
      free: string;
      /** The words of each sample state. */
      states: Record<AppsStoreSampleState, string>;
      rows: AppsStoreSampleRow[];
    };
    /** The toast over the picture, about the last row added. */
    toast: {
      /** "App added. It is on your next invoice." */
      title: string;
      /** `{name}`, `{price}`, `{plan}`: "{name} · {price}, on {plan}". */
      line: string;
    };
  };
  /** The search field in the ink band and its results. */
  search: AppsStoreSearchWords;
  categories: {
    title: string;
    /** Under the title: "Seven categories, the same in the store and in your console." */
    note: string;
    /** `{count}`: under a category's name: "{count} apps" (apps the catalogue files there). */
    count: string;
    /** The last card, every app: "All apps". */
    all: string;
    items: AppsStoreCategoryWords[];
  };
  /** The category page's words (ACA-2604); each category's own words are in `categories.items`. */
  categoryPage: AppsStoreCategoryPageWords;
  /** The words every app card shares (docs/standards/ui.md "Store app card and spotlight"). */
  cards: {
    /** Under one of our own apps' names: "By Academorix". */
    by: string;
    /** Before the partners: "Works with". */
    worksWith: string;
    /** The fact chip of a connection that is free: "Free to connect". */
    free: string;
    /** The fact chip of an app every plan includes: "Included on every plan". */
    included: string;
    /** `{plan}`: the fact chip of an app the chosen plan includes: "Included on {plan}". */
    includedOn: string;
    /** `{plan}`: the fact chip of an app the chosen plan does not have: "Needs {plan}". */
    needs: string;
  };
  shelves: {
    free: AppsStoreShelfWords;
    addOns: AppsStoreShelfWords & {
      /** The link that hands off to the console's app drawer (ACA-2606): "Install". */
      install: string;
      /** `{name}`: the Install link's name for a screen reader: "Install {name} in your console". */
      installNamed: string;
    };
    coming: AppsStoreShelfWords;
  };
  spotlight: {
    title: string;
    note: string;
    /** Over each spotlight's title: "In the spotlight". */
    eyebrow: string;
    items: AppsStoreSpotlight[];
  };
  /** The strip of the partners the apps work with. */
  partners: {
    title: string;
    /** Under the title; says "Works with, not endorsed by". */
    note: string;
    /** `{count}`: the link to the landing's directory: "All {count} connections". */
    all: LinkRef;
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
  /** The lime slab that closes the page. */
  request: {
    eyebrow: string;
    title: string;
    body: string;
    /** "Request an app": an email to hello@ until the request dialog (ACA-2607) exists. */
    action: LinkRef;
    /** Under the action: "Only the tool, what it should do and an email to answer." */
    fine: string;
  };
  /** The store's footer. */
  footer: {
    /** Under the wordmark: what the store is. */
    blurb: string;
    /** The titles of the two columns of categories: "Apps", "More apps". */
    apps: string;
    moreApps: string;
    /** The columns after the categories (Academorix, Help). */
    columns: AppsStoreFooterColumn[];
    /** "Works with, not endorsed by. Marks belong to their owners." */
    worksWith: string;
    /** "Prices in {{currency}}, on the invoice of the 1st." */
    prices: string;
    /** `{year}`: the copyright line, with the company's legal name. */
    copyright: string;
  };
}

export type LandAppsStoreSection = AppsStoreHomeSection;
