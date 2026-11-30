/**
 * The facts of an Apps store app page (ACA-2605; boards AppsStoreApp, Dark, Ar and Phone P1-P3;
 * docs/standards/ui.md "App page parts"): whether the app has a page at all, its price card for each
 * plan with the hand-off to the console, its price by plan, the plans that include it, its related
 * apps and the screenshots its gallery may show. Pure, so the page, its share card and the tests read
 * the same functions; every fact is the catalogue's for the environment the page is served in
 * (`storePageApps` with the Ops status record, then `storeListedApps` for `storeEnv`: an app its pilot
 * switch holds back there is Coming), the price book's through `storeFact`; every word is content.
 *
 * Money (an install and money touch point, HIGH): the store only DISPLAYS the price book's amount for a
 * plan (`addon.<id>.<plan>`, integer minor units, through the landing's one money function); it never
 * computes a first partial month, a total or a discount, and it hands off to the console's install
 * drawer with the app's id and nothing else (`storeInstallHref`), where the server quotes the price,
 * the plan and what the person may do. A Coming app has no price card and no price anywhere on its
 * page; an add-on no plan prices (a contract on every plan) has no page, as it has no card.
 *
 * The store never offers what the console refuses (CTO ruling, 30 Nov; r3): while a paid app can't be
 * charged (`ADD_ON_BILLING_READY` off, so the drawer refuses it as `billing_pending`) no plan gets a
 * hand-off and the card promises no invoice; a plan that would have one says that paid apps are
 * coming and asks instead (`ask`, the page's request dialog with the app's name).
 *
 * Nothing here ranks an app: related apps are the category's in the store's order, never by
 * popularity, and no rating, review count or install count exists to show.
 */
import type { AppEnv } from "@academorix/api";
import {
  ADD_ON_BILLING_READY,
  installOffer,
  storeShowsInstall,
  type AppStoreCategoryId,
} from "@academorix/domain";

import {
  storeFact,
  type PriceLineParts,
  type StoreFact,
  type StoreFactSource,
} from "../marketing/content/apps-store";
import { ACADEMY_PLAN_IDS, type AcademyPlanId } from "../marketing/plan-facts";
import {
  STORE_LANGS,
  STORE_SHOT_MODES,
  type StoreAppEntry,
  type StoreLang,
  type StoreScreenshot,
  type StoreShotMode,
} from "./catalogue-model";
import { categoryApps, storeListedApps, type ListedApp } from "./category";
import { storeUrl } from "./hosts.mjs";
import { storeInstallHref } from "./install";
import { STORE_SEARCHABLE } from "./search-data";

/** How many related apps the page shows (board AppsStoreApp: one row of three). */
export const RELATED_MAX = 3;

/** One plan's line on the price card: what the card shows for the plan chosen in the header. */
export interface PriceCardPlan {
  plan: AcademyPlanId;
  /**
   * The plan's price line from the price book, when the plan sells the app at a price: `amount` is
   * the price-book key shown in the display face (the flat price, or the unit price of a per-check
   * or per-athlete line), `parts` the whole line for the words after it.
   */
  price: { amount: string; parts: PriceLineParts } | null;
  /** What the card says instead on a plan with no price: free, included, or the plan it needs. */
  fact: StoreFact | null;
  /** The hand-off to the console's install drawer (the app id only), or null: no button. */
  install: string | null;
  /**
   * Whether the plan offers "Ask for it" in the button's place: the app would get the hand-off on
   * this plan but paid apps can't be charged yet (`ADD_ON_BILLING_READY` off). Never with `install`.
   */
  ask: boolean;
}

/** One row of "Price by plan": the price book's answer for each plan, never a guessed amount. */
export type PlanRow =
  | { plan: AcademyPlanId; kind: "price"; parts: PriceLineParts }
  | { plan: AcademyPlanId; kind: "free" }
  | { plan: AcademyPlanId; kind: "included" }
  | { plan: AcademyPlanId; kind: "contract" }
  | { plan: AcademyPlanId; kind: "notSold" };

/** One screenshot the gallery shows: the capture of the page's language, light and dark. */
export interface AppShot {
  id: string;
  caption: string;
  alt: string;
  /** The capture's address per colour mode; a mode not captured yet borrows the other one. */
  light: string;
  dark: string;
}

/** Everything an app page states, from the catalogue. */
export interface AppPageModel {
  app: ListedApp;
  /**
   * The price card, per plan; null for a Coming app (its status chip stands there instead).
   * `invoice`: whether the card and "Before you add it" carry the invoice line (a priced plan, and
   * paid apps can be charged).
   */
  priceCard: { plans: PriceCardPlan[]; includedOn: AcademyPlanId[]; invoice: boolean } | null;
  /** Price by plan; null for a Coming app (no price anywhere on its page). */
  planRows: PlanRow[] | null;
  /** Up to three listed apps of the same category, in the store's order. */
  related: ListedApp[];
}

/** The price-book key the price card shows in the display face for a price line. */
export function displayAmount(parts: PriceLineParts): string | null {
  return parts.price ?? parts.unit ?? null;
}

/**
 * Whether an add-on is one the console's drawer would add on a plan once paid apps can be charged:
 * Live or Beta where the page is served, priced on that plan by the price book, and something the
 * drawer can add. A connection, a Coming app, a plan that includes it or does not sell it and an
 * unpriced plan are not.
 */
function drawerSells(entry: StoreAppEntry, source: StoreFactSource, plan: AcademyPlanId): boolean {
  if (entry.ref.kind !== "addOn") return false;
  const at = source.availability;
  if (at.status === "coming" || !at.install) return false;
  return storeShowsInstall(at.status, installOffer(entry.ref.id, plan), true);
}

/**
 * The hand-off of an add-on on a plan: only where the store may show an Install (the drawer sells it
 * on that plan, and paid apps can be charged: `billingReady`, `ADD_ON_BILLING_READY` by default),
 * with the id only. A connection, a Coming app, a plan that includes it or does not sell it, an
 * unpriced plan, a build with no console origin and any paid app while billing is not ready get none.
 */
export function appInstallHref(
  entry: StoreAppEntry,
  source: StoreFactSource,
  plan: AcademyPlanId,
  consoleOrigin?: string,
  billingReady: boolean = ADD_ON_BILLING_READY,
): string | null {
  if (!billingReady || !drawerSells(entry, source, plan)) return null;
  return storeInstallHref(entry.id, consoleOrigin);
}

/** The price card's line for one plan. */
export function priceCardPlan(
  entry: StoreAppEntry,
  source: StoreFactSource,
  plan: AcademyPlanId,
  consoleOrigin?: string,
  billingReady: boolean = ADD_ON_BILLING_READY,
): PriceCardPlan {
  const fact = storeFact(source, plan);
  const amount = fact?.kind === "price" ? displayAmount(fact.parts) : null;
  const price = fact?.kind === "price" && amount ? { amount, parts: fact.parts } : null;
  return {
    plan,
    price,
    fact: price ? null : fact,
    install: price ? appInstallHref(entry, source, plan, consoleOrigin, billingReady) : null,
    ask: price !== null && !billingReady && drawerSells(entry, source, plan),
  };
}

/** Each plan's row of "Price by plan", from the price book's offers; null while the app is Coming. */
export function planRows(source: StoreFactSource): PlanRow[] | null {
  const at = source.availability;
  if (at.status === "coming") return null;
  return ACADEMY_PLAN_IDS.map((plan): PlanRow => {
    const offer = at.offers.find((o) => o.plan === plan);
    if (!offer) return { plan, kind: "notSold" };
    if (offer.offer === "free") return { plan, kind: "free" };
    if (offer.offer === "included") return { plan, kind: "included" };
    if (offer.offer === "contract") return { plan, kind: "contract" };
    const fact = storeFact(source, plan);
    return fact?.kind === "price"
      ? { plan, kind: "price", parts: fact.parts }
      : { plan, kind: "contract" };
  });
}

/** The plans whose offer includes the app, in plan order; none while the app is Coming. */
export function includedOn(source: StoreFactSource): AcademyPlanId[] {
  const at = source.availability;
  if (at.status === "coming") return [];
  return at.offers.filter((o) => o.offer === "included").map((o) => o.plan);
}

/** The listed apps of a category other than `id`, in the store's order, three at most. */
export function relatedApps(
  listed: readonly ListedApp[],
  category: AppStoreCategoryId,
  id: string,
): ListedApp[] {
  return categoryApps(listed, category)
    .filter((a) => a.entry.id !== id)
    .slice(0, RELATED_MAX);
}

/**
 * An app page's facts where the page is served, or null when the store has no page for it: an id
 * the catalogue does not know, or an app the store does not list there (an add-on every plan leaves
 * to a contract).
 */
export function storeAppPage({
  apps,
  id,
  env,
  consoleOrigin,
  billingReady = ADD_ON_BILLING_READY,
}: {
  /** Every app of the catalogue (`storePageApps` with the Ops record). */
  apps: readonly StoreAppEntry[];
  id: string;
  /** The environment the page is served in (`storeEnv`): its pilot switches decide Coming. */
  env: AppEnv;
  /** The console's origin (`NEXT_PUBLIC_CONSOLE_URL`); the build's own when left out. */
  consoleOrigin?: string;
  /** Whether a paid app can be charged; the switch the console's drawer reads when left out. */
  billingReady?: boolean;
}): AppPageModel | null {
  const listed = storeListedApps(apps, env);
  const app = listed.find((a) => a.entry.id === id);
  if (!app) return null;
  const rows = planRows(app.source);
  const plans =
    rows === null
      ? null
      : ACADEMY_PLAN_IDS.map((plan) =>
          priceCardPlan(app.entry, app.source, plan, consoleOrigin, billingReady),
        );
  return {
    app,
    priceCard:
      plans === null
        ? null
        : {
            plans,
            includedOn: includedOn(app.source),
            invoice: billingReady && plans.some((p) => p.price !== null),
          },
    planRows: rows,
    related: relatedApps(listed, app.entry.category, id),
  };
}

/**
 * An app's name in a page language as the catalogue writes it (Arabic for `ar`, English otherwise),
 * for the route's 404 and its share card; null for an id the catalogue does not hold.
 */
export function storeAppName(id: string, locale: string): string | null {
  const app = STORE_SEARCHABLE.find((a) => a.id === id);
  if (!app) return null;
  return locale === "ar" ? app.name.ar : app.name.en;
}

/**
 * The address of an app's page on the store (`/app/<id>`): only an app whose words the page document
 * carries (`appPage.items`) has a page; any other gets null, and its card is not a link.
 */
export function appPageHref(
  items: readonly { app: string }[],
  prefix: string,
  origin: string | null,
): (id: string) => string | null {
  const ids = new Set(items.map((i) => i.app));
  return (id) => (ids.has(id) ? storeUrl(`/app/${id}`, prefix, origin) : null);
}

/* ----------------------------------------------------------------------- the screenshots */

/** Where the docs pipeline's captures are served: the Help Centre serves `apps/docs/public`. */
export const SHOTS_FROM = "apps/docs/public/";

/** A capture's address on the Help Centre, or null for a file outside the docs' public folder. */
export function captureUrl(file: string, helpOrigin: string): string | null {
  if (!file.startsWith(SHOTS_FROM)) return null;
  const path = file.slice(SHOTS_FROM.length);
  if (!/^shots\/[a-z]{2}\/(light|dark)\/[a-z0-9-]+\.png$/.test(path)) return null;
  return `${helpOrigin}/${path}`;
}

/** The catalogue's languages: Arabic for `ar`, English for every other page language. */
export const shotLang = (locale: string): StoreLang => (locale === "ar" ? "ar" : "en");

/**
 * The screenshots the gallery shows in a page language: each shot with a capture in that language,
 * light and dark (a mode not captured yet borrows the other), its caption and alt text the
 * catalogue's. A shot with no capture in the language yet is left out, never drawn empty.
 */
export function appShots(
  shots: readonly StoreScreenshot[],
  locale: string,
  helpOrigin: string,
): AppShot[] {
  const lang = shotLang(locale);
  return shots.flatMap((shot): AppShot[] => {
    const src = (mode: StoreShotMode): string | null => {
      const capture = shot.captures.find((c) => c.lang === lang && c.mode === mode && c.captured);
      return capture ? captureUrl(capture.file, helpOrigin) : null;
    };
    const light = src("light");
    const dark = src("dark");
    const either = light ?? dark;
    if (!either) return [];
    return [
      {
        id: shot.id,
        caption: shot.caption[lang],
        alt: shot.alt[lang],
        light: light ?? either,
        dark: dark ?? either,
      },
    ];
  });
}

/* ------------------------------------------------------------- the generated screenshots */

const isLang = (v: string): v is StoreLang => STORE_LANGS.some((l) => l === v);
const isMode = (v: string): v is StoreShotMode => STORE_SHOT_MODES.some((m) => m === v);

/** One generated entry's screenshots, as `catalogue.generated.json` writes them. */
interface GeneratedScreens {
  id: string;
  screens:
    | { none: string }
    | {
        shots: readonly {
          id: string;
          caption: { en: string; ar: string };
          alt: { en: string; ar: string };
          captures: readonly { lang: string; mode: string; file: string; captured: boolean }[];
        }[];
      };
}

/**
 * An app's screenshots from the generated catalogue (the generator reads the docs screenshot
 * catalogue and its manifest; the page's own build has neither, so it reads them from here): the
 * shots the row names, with whether each capture exists.
 */
export function generatedShots(
  entries: readonly GeneratedScreens[],
  id: string,
): StoreScreenshot[] {
  const entry = entries.find((e) => e.id === id);
  if (!entry || !("shots" in entry.screens)) return [];
  return entry.screens.shots.map((s) => ({
    id: s.id,
    caption: s.caption,
    alt: s.alt,
    captures: s.captures.flatMap((c) =>
      isLang(c.lang) && isMode(c.mode)
        ? [{ lang: c.lang, mode: c.mode, file: c.file, captured: c.captured }]
        : [],
    ),
  }));
}

/* --------------------------------------------------------------------------- who may add */

/** The words of "Before you add it" that say who may add an app, by the catalogue's permission. */
export type PermissionWord = "billing" | "tenant" | "finance" | "member";

export function permissionWord(permission: string): PermissionWord | null {
  switch (permission) {
    case "settings.billing.manage":
      return "billing";
    case "settings.tenant.edit":
      return "tenant";
    case "finance.manage":
      return "finance";
    case "console.access":
      return "member";
    default:
      return null;
  }
}
