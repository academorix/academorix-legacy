/**
 * Builds the Apps store catalogue (ACA-2603, wave a2): each row people wrote
 * (`STORE_APP_SOURCES`) joined with what the product already says about it, so no status, price,
 * plan, mark or country is ever written twice.
 *
 *   category      the shared list in `@academorix/domain` (`storeCategoryOfIntegration`,
 *                 `STORE_CATEGORY_OF_ADD_ON`); only a provider the catalogue does not file names one;
 *   availability  per environment: the status from the one status source (`store-status.function.ts`: the
 *                 pilot switch, then the landing's answer), and only while it is not Coming, the
 *                 price book's offers and whether the console's install drawer can add it;
 *   offers        the price book (`ADD_ONS[].perPlan`): free, included (with its quantity and unit
 *                 price), contract (never an amount) or a price as one of the store's price-line
 *                 patterns, every amount in integer minor units per currency with its price-table
 *                 key. An add-on the book sells on no plan is left out of the store (off the page);
 *   screens       the docs screenshot catalogue and its manifest: every shot in en and ar, light and
 *                 dark, and whether each capture exists yet;
 *   partners      names from the directory (or `STORE_PARTNER_NAMES`), marks from `provider-marks.ts`;
 *   processing    the processor catalogue's name, place, country and location of each key;
 *   search        the row's own search words, and each partner's other spellings
 *                 (`STORE_PARTNER_WORDS`), so the store's search reads this catalogue only.
 *
 * Pure: the inputs that live outside the landing (the docs catalogue and manifest, the Ops record,
 * the flag overrides) are handed in, so the generator, the tests and the store pages read the same
 * function.
 */
import type { AppEnv, OverrideMap } from "@academorix/api";
import {
  ACADEMY_PLAN_IDS,
  ADD_ONS,
  STORE_CATEGORY_OF_ADD_ON,
  processorEntry,
  storeCategoryOfIntegration,
  type AcademyPlanId,
  type AddOnId,
  type AppStoreCategoryId,
  type Prices,
  type ProcessorWhere,
} from "@academorix/domain";

import { PROVIDER_MARKS } from "../../components/land/kit/provider-marks";
import {
  INTEGRATION_DIRECTORY,
  type IntegrationEntry,
} from "../../components/land/sections/integrations/catalogue";
import {
  addOnKey,
  addOnPriceLine,
  type StatusRecord,
} from "../../constants/marketing/content/apps-store.constant";
import { priceText } from "../../constants/marketing/prices/money.constant";
import {
  STORE_ENVS,
  STORE_LANGS,
  STORE_PARTNER_NAMES,
  STORE_SHOT_MODES,
  type StoreAppEntry,
  type StoreAppRef,
  type StoreAppSource,
  type StoreAvailability,
  type StorePartner,
  type StorePlanOffer,
  type StorePriceAmount,
  type StoreProcessing,
  type StoreScreenshot,
  type StoreShotCapture,
  type StoreText,
  type StoreWords,
} from "./catalogue-model.function";
import { STORE_APP_SOURCES, STORE_PARTNER_WORDS } from "./catalogue-source.function";
import { storeAppStatus } from "./store-status.function";

/** One shot of the docs screenshot catalogue, as far as the store reads it. */
export interface ShotSpec {
  app?: string;
  caption?: Readonly<Record<string, string>>;
  alt?: Readonly<Record<string, string>>;
}

/** What the builder reads from outside the landing. */
export interface StoreBuildInputs {
  /** apps/academorix/docs/src/constants/shots.catalogue.json */
  shots: Readonly<Record<string, ShotSpec>>;
  /** apps/academorix/docs/src/constants/shots.generated.json: `<lang>/<mode>/<id>` → true for each capture that exists. */
  captured: Readonly<Record<string, boolean>>;
  /** The Ops status record, when the website endpoint answered; the code's answer otherwise. */
  statusRecord?: StatusRecord | null;
  /** The flag catalogue's global overrides, when the reader has them. */
  flagOverrides?: OverrideMap | null;
  /** The rows to build (the written catalogue unless a test hands in its own). */
  sources?: readonly StoreAppSource[];
}

export interface StoreBuild {
  entries: StoreAppEntry[];
  /** Apps left out of the store on purpose (an add-on the price book sells on no plan). */
  offPage: string[];
  problems: string[];
}

/** Where the docs pipeline writes a capture, from the repository root. */
export const shotFile = (lang: string, mode: string, id: string): string =>
  `apps/academorix/docs/public/shots/${lang}/${mode}/${id}.png`;

/** The manifest key of a capture (apps/academorix/docs/src/constants/shots.generated.json). */
export const shotKey = (lang: string, mode: string, id: string): string => `${lang}/${mode}/${id}`;

/** The store's address segment of an app. */
export const storeAppId = (ref: StoreAppRef): string =>
  ref.kind === "connection" ? ref.slug : addOnKey(ref.id);

const directoryEntry = (slug: string): IntegrationEntry | undefined =>
  INTEGRATION_DIRECTORY.find((e) => e.slug === slug);

/** A partner's product name: the directory's, else the store's own short list. */
export function partnerName(key: string): string | null {
  return directoryEntry(key)?.name ?? STORE_PARTNER_NAMES[key] ?? null;
}

/** The one country a processor's place is, as an ISO 3166 code; null when it is not one country. */
export function processingCountry(where: ProcessorWhere): string | null {
  if (where === "uae") return "AE";
  if (where === "saudi") return "SA";
  if (where === "us") return "US";
  return null;
}

const amount = (key: string, prices: Prices): StorePriceAmount => ({ key, minor: { ...prices } });

type PriceOffer = Extract<StorePlanOffer, { offer: "price" }>;

/** How an add-on stands on each plan that has it, from the price book. */
export function addOnOffers(id: AddOnId): { offers: StorePlanOffer[]; problems: string[] } {
  const offers: StorePlanOffer[] = [];
  const problems: string[] = [];
  const def = ADD_ONS[id];
  for (const plan of ACADEMY_PLAN_IDS) {
    const on = def.perPlan[plan];
    if (on.kind === "not_sold") continue;
    if (on.kind === "contract") {
      offers.push({ plan, offer: "contract" });
      continue;
    }
    if (on.kind === "included") {
      offers.push({
        plan,
        offer: "included",
        ...(on.quantity === undefined ? {} : { quantity: on.quantity }),
        ...(on.perUnit ? { unit: amount(`addon.${id}.${plan}.unit`, on.perUnit) } : {}),
      });
      continue;
    }
    const parts = addOnPriceLine(id, plan);
    if (!parts) {
      problems.push(`${id} on ${plan}: the price book's shape has no store price-line pattern`);
      continue;
    }
    const offer: PriceOffer = { plan, offer: "price", line: parts.line };
    if (parts.price) offer.price = amount(parts.price, on.amount);
    if (parts.setup) {
      if (on.setup) offer.setup = amount(parts.setup, on.setup);
      else problems.push(`${id} on ${plan}: a setup line without a setup price`);
    }
    if (parts.unit) {
      if (on.perUnit) offer.unit = amount(parts.unit, on.perUnit);
      else problems.push(`${id} on ${plan}: a unit line without a unit price`);
    }
    if (parts.count !== undefined) offer.count = parts.count;
    offers.push(offer);
  }
  return { offers, problems };
}

/** How a provider stands on each plan: free or included everywhere, or its add-on's offers. */
export function connectionOffers(e: IntegrationEntry): {
  offers: StorePlanOffer[];
  problems: string[];
} {
  if (e.price.kind === "addOn") return addOnOffers(e.price.addOn);
  const free = e.price.kind === "free";
  return {
    offers: ACADEMY_PLAN_IDS.map((plan): StorePlanOffer =>
      free ? { plan, offer: "free" } : { plan, offer: "included" },
    ),
    problems: [],
  };
}

/**
 * The console's install drawer can add the app: it is sold on a plan other than by contract, and
 * it is something to set up (part of every plan with nothing to set up has no install card).
 */
export function storeInstallable(
  offers: readonly StorePlanOffer[],
  screens: StoreAppSource["screens"],
): boolean {
  if ("none" in screens && screens.none === "behindTheScenes") return false;
  return offers.some((o) => o.offer !== "contract");
}

/** The app in one environment: Coming carries nothing; otherwise its offers and install card. */
export function availabilityOf(
  status: StoreAvailability["status"],
  offers: readonly StorePlanOffer[],
  screens: StoreAppSource["screens"],
): StoreAvailability {
  if (status === "coming") return { status };
  return { status, install: storeInstallable(offers, screens), offers };
}

function categoryOf(
  source: StoreAppSource,
  e: IntegrationEntry | undefined,
): AppStoreCategoryId | null {
  if (source.ref.kind === "addOn") return STORE_CATEGORY_OF_ADD_ON[source.ref.id];
  const filed = e?.catalogueId ? storeCategoryOfIntegration(e.catalogueId) : null;
  return filed ?? source.category ?? null;
}

/** Both languages of a docs caption or alt text, or null when one is missing. */
function bothLangs(words: Readonly<Record<string, string>> | undefined): StoreText | null {
  const en = words?.en?.trim();
  const ar = words?.ar?.trim();
  return en && ar ? { en, ar } : null;
}

function screenshot(
  id: string,
  inputs: StoreBuildInputs,
): { shot: StoreScreenshot | null; problem: string | null } {
  const spec = inputs.shots[id];
  if (!spec) return { shot: null, problem: `shot "${id}" is not in the docs screenshot catalogue` };
  if (spec.app !== "console")
    return { shot: null, problem: `shot "${id}" is not a console shot of the docs pipeline` };
  const caption = bothLangs(spec.caption);
  const alt = bothLangs(spec.alt);
  if (!caption || !alt)
    return { shot: null, problem: `shot "${id}" needs a caption and an alt text in en and ar` };
  const captures: StoreShotCapture[] = [];
  for (const lang of STORE_LANGS)
    for (const mode of STORE_SHOT_MODES)
      captures.push({
        lang,
        mode,
        file: shotFile(lang, mode, id),
        captured: inputs.captured[shotKey(lang, mode, id)] === true,
      });
  return { shot: { id, caption, alt, captures }, problem: null };
}

/** A partner nobody writes another way. */
const NO_WORDS: StoreWords = { en: [], ar: [] };

function partners(keys: readonly string[]): { list: StorePartner[]; problems: string[] } {
  const list: StorePartner[] = [];
  const problems: string[] = [];
  for (const key of keys) {
    const name = partnerName(key);
    if (name === null) problems.push(`partner "${key}" is neither a directory provider nor named`);
    else
      list.push({
        key,
        name,
        mark: key in PROVIDER_MARKS,
        alsoCalled: STORE_PARTNER_WORDS[key] ?? NO_WORDS,
      });
  }
  return { list, problems };
}

function processing(keys: readonly string[]): { list: StoreProcessing[]; problems: string[] } {
  const list: StoreProcessing[] = [];
  const problems: string[] = [];
  for (const key of keys) {
    const p = processorEntry(key);
    if (!p) problems.push(`processor "${key}" is not in the processor catalogue`);
    else
      list.push({
        key,
        name: p.name,
        where: p.where,
        country: processingCountry(p.where),
        location: p.location,
      });
  }
  return { list, problems };
}

/** The result of building one row: an entry, or why there is none. */
export interface StoreEntryBuild {
  entry: StoreAppEntry | null;
  /** True when the row is left out on purpose (an add-on sold on no plan stays off the page). */
  offPage: boolean;
  problems: string[];
}

/** One row, built; `null` with its problems when a fact it needs is missing. */
export function buildStoreEntry(source: StoreAppSource, inputs: StoreBuildInputs): StoreEntryBuild {
  const id = storeAppId(source.ref);
  const at = (p: string) => `${id}: ${p}`;
  const e = source.ref.kind === "connection" ? directoryEntry(source.ref.slug) : undefined;
  if (source.ref.kind === "connection" && !e)
    return {
      entry: null,
      offPage: false,
      problems: [at("not a provider of the integrations directory")],
    };

  const problems: string[] = [];
  const category = categoryOf(source, e);
  if (category === null) problems.push(at("no store category (the shared list files none)"));
  if (source.ref.kind === "connection" && e?.catalogueId && source.category)
    problems.push(at("the shared list files this provider; a written category would differ"));

  let name: StoreText | null = null;
  if (e) {
    if (source.name) problems.push(at("a provider is named by its product name, never written"));
    name = { en: e.name, ar: e.name };
  } else if (source.name) name = source.name;
  else problems.push(at("an add-on needs its name in en and ar"));

  const priced =
    source.ref.kind === "addOn" ? addOnOffers(source.ref.id) : e ? connectionOffers(e) : null;
  if (priced) problems.push(...priced.problems.map(at));
  const offers = priced?.offers ?? [];
  // An add-on the price book sells on no plan has no price to show: it stays off the page.
  if (source.ref.kind === "addOn" && offers.length === 0 && priced?.problems.length === 0)
    return { entry: null, offPage: true, problems: [] };

  const pilotFlag = source.pilotFlag ?? null;
  const statusInputs = {
    record: inputs.statusRecord ?? null,
    flagOverrides: inputs.flagOverrides ?? null,
  };
  const statuses = STORE_ENVS.map((env) => ({
    env,
    status: storeAppStatus(source.ref, env, statusInputs),
  }));
  if (statuses.some((s) => s.status === null))
    problems.push(at("the status source lists no status (unlisted add-on)"));

  let screens: StoreAppEntry["screens"];
  if ("none" in source.screens) screens = { none: source.screens.none };
  else {
    const shots: StoreScreenshot[] = [];
    for (const shotId of source.screens.shots) {
      const r = screenshot(shotId, inputs);
      if (r.problem) problems.push(at(r.problem));
      if (r.shot) shots.push(r.shot);
    }
    screens = { shots };
  }

  const works = partners(source.worksWith);
  problems.push(...works.problems.map(at));
  const proc = processing(source.processors);
  problems.push(...proc.problems.map(at));

  const minimumPlan: AcademyPlanId | null =
    source.ref.kind === "addOn"
      ? ADD_ONS[source.ref.id].minimumPlan
      : e?.price.kind === "addOn"
        ? ADD_ONS[e.price.addOn].minimumPlan
        : null;

  const availability: Partial<Record<AppEnv, StoreAvailability>> = {};
  for (const { env, status } of statuses)
    if (status !== null) availability[env] = availabilityOf(status, offers, source.screens);
  const development = availability.development;
  const staging = availability.staging;
  const production = availability.production;

  if (
    category === null ||
    name === null ||
    development === undefined ||
    staging === undefined ||
    production === undefined
  )
    return { entry: null, offPage: false, problems };
  return {
    entry: {
      id,
      ref: source.ref,
      category,
      pilotFlag,
      availability: { development, staging, production },
      icon: source.icon,
      name,
      tagline: source.tagline,
      comingTagline: source.comingTagline ?? null,
      searchWords: source.searchWords,
      screens,
      worksWith: works.list,
      requirements: {
        plans: offers.map((o) => o.plan),
        minimumPlan,
        permission: source.permission,
      },
      access: source.access,
      processing: proc.list,
      untracedProvider: source.untracedProvider === true,
    },
    offPage: false,
    problems,
  };
}

/** Every row, built in the written order, with every problem met on the way. */
export function buildStoreCatalogue(inputs: StoreBuildInputs): StoreBuild {
  const entries: StoreAppEntry[] = [];
  const offPage: string[] = [];
  const problems: string[] = [];
  for (const source of inputs.sources ?? STORE_APP_SOURCES) {
    const r = buildStoreEntry(source, inputs);
    problems.push(...r.problems);
    if (r.entry) entries.push(r.entry);
    if (r.offPage) offPage.push(storeAppId(source.ref));
  }
  return { entries, offPage, problems };
}

/** The app in an environment (status, and while it is not Coming its offers and install card). */
export const storeAvailabilityIn = (entry: StoreAppEntry, env: AppEnv): StoreAvailability =>
  entry.availability[env];

/** The app's offer on the chosen plan in an environment; null while Coming or not sold there. */
export function storeOfferOn(
  entry: StoreAppEntry,
  env: AppEnv,
  plan: AcademyPlanId,
): StorePlanOffer | null {
  const a = entry.availability[env];
  if (a.status === "coming") return null;
  return a.offers.find((o) => o.plan === plan) ?? null;
}

/**
 * One amount of an offer in words, through the landing's one money function (integer minor units
 * in, "AED 29.00" out); null when the price book has no amount in that currency (never guessed).
 */
export function storePriceText(price: StorePriceAmount, currency: string): string | null {
  const minor = price.minor[currency];
  return minor === undefined ? null : priceText(minor, currency);
}

/**
 * Every app as the store's pages draw it (the home's cards, sample rows and spotlights): the
 * generator's own build, made when the page renders with the Ops status record, so a Live flag
 * turning on changes the page without a regeneration, and every status, price and partner is the
 * catalogue's. The home shows no screenshot, so no screenshot catalogue is read here; the shots'
 * checks are the generator's (`--check`), not the page's.
 */
export function storePageApps(record: StatusRecord | null): StoreAppEntry[] {
  return buildStoreCatalogue({ shots: {}, captured: {}, statusRecord: record }).entries;
}
