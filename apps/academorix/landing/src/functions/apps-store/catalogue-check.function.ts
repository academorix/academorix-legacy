/**
 * The Apps store catalogue's checks (ACA-2603, wave a2), run by `scripts/gen-apps-store-catalogue.mjs`
 * (the generator refuses to write, and `--check` fails, on any problem) and by the landing's tests.
 *
 * Every entry must have:
 *   - a row, exactly one, for every provider of the integrations directory and every add-on the
 *     shared category list files as an app, under a unique lower-case address; a row writes no
 *     status, availability, price, plan or install of its own (`storeSourceProblems`), and the
 *     source file holds no literal status (`literalStatusProblems`);
 *   - an icon: the provider's own mark from `provider-marks.ts` when one exists, a name tile only
 *     when none does, and for one of our own apps its tile of the app icon family; never one of
 *     our tiles on a partner's app;
 *   - its name and one line in English and Arabic (the Arabic in Arabic script; a missing `ar` is a
 *     problem), and no ranking word ("popular", ratings, installs …) in either; an app Coming in
 *     any environment also has a Coming line (`comingTagline`, lt6, ACA-2971) that starts
 *     "Coming: " / "قريباً: " in both languages, while its live line never starts so (it is shown
 *     beside a Live chip);
 *   - a category of the shared list;
 *   - in each environment, the status the one status source gives (`store-status.function.ts`); a Coming
 *     app carries no price, offer or install card; a Live or Beta app is sold on a plan;
 *   - screenshots unless it is Coming everywhere: shots of the docs pipeline in en and ar, light
 *     and dark; no shot only for a stated reason that fits (not built, part of every plan, a
 *     service of our team, or a console screen still missing, which is a release item);
 *   - price lines that resolve in the price book: every key in the price table with the same
 *     integer minor units in every currency, plans that respect the minimum plan;
 *   - a permission of the permission catalogue, and `settings.billing.manage` for anything sold at
 *     a price or under a contract;
 *   - a disclosure (reads / changes / never / if you disconnect) in the closed vocabularies unless
 *     it is Coming everywhere, a "never" list that shares nothing with the other two, and its
 *     processors, each with the processor catalogue's place and country;
 *   - no canvas blob id or `/_blob/` address anywhere (pictures ship from the app's own assets);
 *   - a pilot switch, when it names one, that is a key of the flag catalogue and the very switch
 *     the status source reads for the app (its row's `pilotFlag`);
 *   - search words (wave a3): at least three in each language, each in its own script, none that
 *     folds to nothing or repeats another once folded, none that ranks and none that is a status
 *     word; the same for each partner's other spellings, which must name a partner of the
 *     catalogue (as must the search band's examples).
 *
 * Release items (`storeReleaseItems`): what must be true before the store opens in production
 * (every screenshot captured in all four variants, no console screen missing, every outside
 * provider traced). While the store is closed they are listed; once `storeInProduction` is set
 * they fail the check.
 */
import { isFlagKey, type OverrideMap } from "@academorix/api";
import {
  ACADEMY_PLAN_IDS,
  ADD_ONS,
  APP_STORE_CATEGORY_IDS,
  type AcademyPlanId,
} from "@academorix/domain";

import { PROVIDER_MARKS } from "../../components/land/kit/provider-marks";
import { INTEGRATION_DIRECTORY } from "../../components/land/sections/integrations/catalogue";
import {
  STORE_ADD_ON_IDS,
  type StatusRecord,
} from "../../constants/marketing/content/apps-store.constant";
import { partnerName, processingCountry, storeAppId } from "./catalogue.function";
import {
  COMING_LINE_START,
  DATA_KINDS,
  DISCONNECT_KINDS,
  STORE_ENVS,
  STORE_LANGS,
  STORE_SHOT_MODES,
  isStoreAppIconName,
  type DataAccess,
  type StoreAppEntry,
  type StoreAppSource,
  type StorePlanOffer,
  type StorePriceAmount,
  type StoreWords,
} from "./catalogue-model.function";
import {
  BILLING_PERMISSION,
  STORE_APP_SOURCES,
  STORE_PARTNER_WORDS,
  STORE_SEARCH_EXAMPLES,
} from "./catalogue-source.function";
import { normaliseSearch } from "./search-normalise.function";
import { pilotSwitchOf, storeAppStatus } from "./store-status.function";

/** What the checks read from outside the store's own modules. */
export interface StoreCheckRefs {
  /** The permission catalogue's keys (`ACADEMORIX_PERMISSIONS.keys` of `@academorix/iam`). */
  permissions: readonly string[];
  /** The price book as a price table (`codePriceTable()`): key → currency → minor units. */
  priceTable: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** The store is open in production (`APPS_STORE_IN_PRODUCTION`): release items then fail. */
  storeInProduction: boolean;
  /** The Ops status record the entries were built with (null: the code's answer). */
  statusRecord?: StatusRecord | null;
  /** The flag overrides the entries were built with (null: the catalogue defaults). */
  flagOverrides?: OverrideMap | null;
}

const ADDRESS = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ARABIC = /[؀-ۿ]/;
/** Words that rank an app; the store holds no ratings, "popular" labels or install counts. */
const RANKING_EN =
  /\b(?:popular|most[- ]installed|installs?|installed by|downloads?|ratings?|rated|best[- ]?selling|trending|top[- ]rated|stars?)\b|#1/i;
const RANKING_AR = /الأكثر|تقييم|تنزيل|شعبي|نجوم/;
/** A search word may not praise or rank either ("best", "top", "favourite", "الأفضل"). */
const RANKING_WORD_EN = /\b(?:best|top|favou?rite|trending|hot)\b/i;
const RANKING_WORD_AR = /الأفضل|الافضل|الاكثر|المفضل/;
/** A search word is never a status: the status source decides, the search only finds. */
const STATUS_WORD = /^(?:live|beta|coming|coming soon|new|متاح|تجريبي|قريبا|قريبًا|جديد)$/i;
/** The fewest search words an app carries in each language. */
export const MIN_SEARCH_WORDS = 3;
/** Field names that would carry a ranking, anywhere in an entry. */
const RANKING_FIELD = /rating|review|popular|installCount|installs|download|rank|stars/i;
/** Keys a written row may not carry: these facts are read, never written. */
const READ_ONLY_KEYS: readonly string[] = [
  "status",
  "availability",
  "live",
  "coming",
  "beta",
  "offers",
  "price",
  "prices",
  "plans",
  "minimumPlan",
  "install",
];
/** A canvas picture id: a `/_blob/` address or a bare 32-hex id. */
const BLOB = /\/_blob\/|(?:^|[^0-9a-f])[0-9a-f]{32}(?:[^0-9a-f]|$)/i;
/** A literal status in source text: a `status:` key or a quoted status word. */
const LITERAL_STATUS =
  /\b(?:status|availability)\s*:|["'`](?:live|beta|coming|shipped|beta_invite)["'`]/;

const planIndex = (p: AcademyPlanId): number => ACADEMY_PLAN_IDS.indexOf(p);

/** The problems of one text in every store language (a missing language is one of them). */
export function textProblems(
  field: string,
  text: Partial<Record<string, unknown>> | undefined,
  arabicScript: boolean,
): string[] {
  const out: string[] = [];
  const words: Partial<Record<string, string>> = {};
  for (const lang of STORE_LANGS) {
    const value = text?.[lang];
    if (typeof value !== "string") out.push(`${field}.${lang} is missing`);
    else if (value.trim() === "") out.push(`${field}.${lang} is empty`);
    else words[lang] = value;
  }
  const en = words.en ?? "";
  const ar = words.ar ?? "";
  if (arabicScript && ar !== "" && !ARABIC.test(ar))
    out.push(`${field}.ar is not written in Arabic`);
  if (ARABIC.test(en)) out.push(`${field}.en carries Arabic script`);
  if (RANKING_EN.test(en) || RANKING_AR.test(ar))
    out.push(`${field} ranks the app (no ratings, "popular" labels or install counts)`);
  return out;
}

/** The closed vocabularies: every word in English and in Arabic script. */
export function vocabularyProblems(): string[] {
  const out: string[] = [];
  for (const [key, words] of Object.entries(DATA_KINDS))
    out.push(...textProblems(`data kind "${key}"`, words, true));
  for (const [key, words] of Object.entries(DISCONNECT_KINDS))
    out.push(...textProblems(`disconnect "${key}"`, words, true));
  return out;
}

/** The problems of a list of search words (an app's own, or a partner's other spellings). */
export function wordsProblems(field: string, words: StoreWords, min: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const lang of STORE_LANGS) {
    if (words[lang].length < min) out.push(`${field}.${lang} needs at least ${min} words`);
    for (const word of words[lang]) {
      const at = `${field}.${lang} "${word}"`;
      if (word !== word.trim() || word === "") out.push(`${at} has stray space or is empty`);
      if (lang === "ar" && !ARABIC.test(word)) out.push(`${at} is not written in Arabic`);
      if (lang === "en" && ARABIC.test(word)) out.push(`${at} carries Arabic script`);
      const ranks =
        lang === "en"
          ? RANKING_EN.test(word) || RANKING_WORD_EN.test(word)
          : RANKING_AR.test(word) || RANKING_WORD_AR.test(word);
      if (ranks) out.push(`${at} ranks an app (no ratings, "popular" or "best")`);
      if (STATUS_WORD.test(word.trim()))
        out.push(`${at} is a status word; the status source decides`);
      const folded = normaliseSearch(word);
      if (folded === "") out.push(`${at} folds to nothing`);
      else if (seen.has(folded)) out.push(`${at} repeats another word once folded`);
      seen.add(folded);
    }
  }
  return out;
}

/**
 * The partners' other spellings and the search band's examples, against the partners the rows
 * name: a spelling for a partner no app works with finds nothing, and an example must find an app.
 */
export function searchWordsProblems(
  sources: readonly StoreAppSource[],
  partnerWords: Readonly<Record<string, StoreWords>> = STORE_PARTNER_WORDS,
  examples: readonly string[] = STORE_SEARCH_EXAMPLES,
): string[] {
  const out: string[] = [];
  const partners = new Set(sources.flatMap((s) => s.worksWith));
  for (const [key, words] of Object.entries(partnerWords)) {
    if (!partners.has(key))
      out.push(`search: "${key}" has other spellings but no app works with it`);
    out.push(...wordsProblems(`search: "${key}" alsoCalled`, words, 0));
  }
  for (const key of examples)
    if (!partners.has(key)) out.push(`search: the example "${key}" is no partner of an app`);
  if (new Set(examples).size !== examples.length) out.push("search: an example twice");
  if (examples.length === 0) out.push("search: the band offers no partner to try");
  return out;
}

function accessProblems(access: DataAccess): string[] {
  const out: string[] = [];
  const lists = { reads: access.reads, changes: access.changes, never: access.never };
  for (const [name, list] of Object.entries(lists)) {
    for (const kind of list)
      if (!(kind in DATA_KINDS)) out.push(`${name}: "${kind}" is not a data kind`);
    if (new Set(list).size !== list.length) out.push(`${name} names a data kind twice`);
  }
  if (access.never.length === 0) out.push("never is empty (say what it never touches)");
  if (access.reads.length + access.changes.length === 0)
    out.push("reads and changes are both empty");
  const touched = new Set([...access.reads, ...access.changes]);
  for (const kind of access.never)
    if (touched.has(kind)) out.push(`"${kind}" is both touched and never touched`);
  const gone = access.ifDisconnected;
  if (gone.length === 0) out.push("ifDisconnected is empty (say what happens if you disconnect)");
  for (const kind of gone)
    if (!(kind in DISCONNECT_KINDS)) out.push(`ifDisconnected: "${kind}" is not a disconnect kind`);
  if (new Set(gone).size !== gone.length) out.push("ifDisconnected names an outcome twice");
  return out;
}

function amountProblems(price: StorePriceAmount, table: StoreCheckRefs["priceTable"]): string[] {
  const out: string[] = [];
  const book = table[price.key];
  if (!book) return [`price "${price.key}" is not in the price book`];
  for (const [currency, minor] of Object.entries(price.minor))
    if (!Number.isInteger(minor) || minor < 0)
      out.push(`price "${price.key}" ${currency} is not integer minor units`);
  const mine = Object.keys(price.minor).sort().join(",");
  const theirs = Object.keys(book).sort().join(",");
  if (mine !== theirs) out.push(`price "${price.key}" currencies differ from the price book`);
  for (const [currency, minor] of Object.entries(book))
    if (price.minor[currency] !== undefined && price.minor[currency] !== minor)
      out.push(`price "${price.key}" ${currency} differs from the price book`);
  return out;
}

function offerAmounts(offers: readonly StorePlanOffer[]): StorePriceAmount[] {
  const out: StorePriceAmount[] = [];
  for (const o of offers) {
    if (o.offer === "price") {
      if (o.price) out.push(o.price);
      if (o.setup) out.push(o.setup);
      if (o.unit) out.push(o.unit);
    } else if (o.offer === "included" && o.unit) out.push(o.unit);
  }
  return out;
}

function rankingFields(value: unknown, path: string, out: string[]): void {
  if (Array.isArray(value)) value.forEach((v, i) => rankingFields(v, `${path}[${i}]`, out));
  else if (value !== null && typeof value === "object")
    for (const [k, v] of Object.entries(value)) {
      if (RANKING_FIELD.test(k)) out.push(`field "${path}.${k}" would rank the app`);
      rankingFields(v, `${path}.${k}`, out);
    }
}

/** Every string anywhere in a value that is a canvas picture id or a `/_blob/` address. */
export function blobProblems(value: unknown, path: string): string[] {
  const out: string[] = [];
  const walk = (v: unknown, at: string): void => {
    if (typeof v === "string") {
      if (BLOB.test(v)) out.push(`${at} holds a canvas blob id ("${v}"); ship the app's own asset`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${at}[${i}]`));
    else if (v !== null && typeof v === "object")
      for (const [k, x] of Object.entries(v)) walk(x, `${at}.${k}`);
  };
  walk(value, path);
  return out;
}

/** Each line of the written source that states a status itself (a status is read, never written). */
export function literalStatusProblems(text: string, file: string): string[] {
  const out: string[] = [];
  text.split("\n").forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, "").replace(/^\s*\*.*$/, "");
    if (LITERAL_STATUS.test(code))
      out.push(
        `${file}:${i + 1} writes a literal status ("${line.trim()}"); the status source decides`,
      );
  });
  return out;
}

/** The problems of one environment's availability. */
function availabilityProblems(entry: StoreAppEntry, refs: StoreCheckRefs): string[] {
  const out: string[] = [];
  const inputs = { record: refs.statusRecord ?? null, flagOverrides: refs.flagOverrides ?? null };
  if (entry.pilotFlag !== null && !isFlagKey(entry.pilotFlag))
    out.push(`pilotFlag "${entry.pilotFlag}" is not a key of the flag catalogue`);
  const reads = pilotSwitchOf(entry.ref);
  if (entry.pilotFlag !== reads)
    out.push(
      `pilotFlag "${entry.pilotFlag ?? "none"}" is not the switch the status source reads ("${reads ?? "none"}")`,
    );
  for (const env of STORE_ENVS) {
    const a = entry.availability[env];
    if (!a) {
      out.push(`availability.${env} is missing`);
      continue;
    }
    const want = storeAppStatus(entry.ref, env, inputs);
    if (a.status !== want)
      out.push(
        `availability.${env} says ${a.status}; the status source says ${want ?? "nothing"} (a written status)`,
      );
    if (a.status === "coming") {
      const extra = Object.keys(a).filter((k) => k !== "status");
      if (extra.length > 0)
        out.push(
          `availability.${env}: a Coming app carries no price or install card (found ${extra.join(", ")})`,
        );
      continue;
    }
    if (a.offers.length === 0) out.push(`availability.${env}: live but no plan has it`);
    for (const price of offerAmounts(a.offers))
      out.push(...amountProblems(price, refs.priceTable).map((p) => `availability.${env}: ${p}`));
    const plans = a.offers.map((o) => o.plan);
    if (plans.join(",") !== entry.requirements.plans.join(","))
      out.push(`availability.${env}: offers' plans differ from the requirements`);
    if (a.install && !a.offers.some((o) => o.offer !== "contract"))
      out.push(`availability.${env}: an install card for an app sold only by contract`);
  }
  return out;
}

/**
 * The lines of an app (lt6, ACA-2971): wherever it is Coming it shows its Coming line, which says
 * Coming at its start in every store language; its live line, shown beside a Live or Beta chip,
 * never does. An app Coming nowhere needs no Coming line.
 */
export function comingLineProblems(
  entry: Pick<StoreAppEntry, "availability" | "tagline" | "comingTagline">,
): string[] {
  const out: string[] = [];
  const comingIn = STORE_ENVS.filter((env) => entry.availability[env].status === "coming");
  if (comingIn.length > 0 && !entry.comingTagline)
    out.push(`comingTagline: Coming in ${comingIn.join(", ")}, so it needs its Coming line`);
  for (const lang of STORE_LANGS) {
    const start = COMING_LINE_START[lang];
    const coming = entry.comingTagline?.[lang];
    if (typeof coming === "string" && !coming.startsWith(start))
      out.push(`comingTagline.${lang} does not start "${start}"`);
    if (entry.tagline[lang]?.startsWith(start))
      out.push(
        `tagline.${lang} says Coming; it is the live line (the Coming one is comingTagline)`,
      );
  }
  return out;
}

/** The app is Coming in every environment (nothing of it is built yet). */
export const comingEverywhere = (entry: StoreAppEntry): boolean =>
  STORE_ENVS.every((env) => entry.availability[env].status === "coming");

/** The offers of the first environment the app is Live or Beta in; null while Coming everywhere. */
function liveOffers(entry: StoreAppEntry): readonly StorePlanOffer[] | null {
  for (const env of STORE_ENVS) {
    const a = entry.availability[env];
    if (a.status !== "coming") return a.offers;
  }
  return null;
}

/** The app is sold at a price or under a contract somewhere. */
const billed = (entry: StoreAppEntry): boolean =>
  STORE_ENVS.some((env) => {
    const a = entry.availability[env];
    return (
      a.status !== "coming" && a.offers.some((o) => o.offer === "price" || o.offer === "contract")
    );
  });

/** The problems of one built entry. */
export function storeEntryProblems(entry: StoreAppEntry, refs: StoreCheckRefs): string[] {
  const out: string[] = [];
  const slug = entry.ref.kind === "connection" ? entry.ref.slug : null;
  const conn = slug === null ? undefined : INTEGRATION_DIRECTORY.find((e) => e.slug === slug);
  const notBuilt = comingEverywhere(entry);

  if (!ADDRESS.test(entry.id)) out.push("its address is not lower case words joined by -");

  // Icon
  const own = conn ? conn.slug : null;
  const ownMark = own !== null && own in PROVIDER_MARKS;
  if (entry.icon.kind === "mark") {
    if (!(entry.icon.partner in PROVIDER_MARKS))
      out.push(`icon: no mark for "${entry.icon.partner}" in provider-marks.ts`);
  } else if (entry.icon.kind === "nameTile") {
    if (entry.icon.partner in PROVIDER_MARKS)
      out.push(`icon: "${entry.icon.partner}" has a mark; a name tile would hide it`);
    if (partnerName(entry.icon.partner) === null)
      out.push(`icon: "${entry.icon.partner}" has no name for its tile`);
  } else if (entry.icon.kind === "app") {
    if (!isStoreAppIconName(entry.icon.name))
      out.push(`icon: "${entry.icon.name}" is not a tile of the app icon family`);
  } else out.push("icon: a mark, a name tile or a tile of the app icon family");
  if (ownMark && (entry.icon.kind !== "mark" || entry.icon.partner !== own))
    out.push(`icon: the provider's own mark ("${own}") is the icon`);
  // Ours: an add-on, or a connection we sell as an add-on (Webhooks and API) with no mark of its own.
  const ours = entry.ref.kind === "addOn" || (!ownMark && conn?.price.kind === "addOn");
  if (ours && entry.icon.kind !== "app")
    out.push("icon: one of our own apps shows its tile of the app icon family");
  if (!ours && entry.icon.kind === "app")
    out.push("icon: a partner's app shows its own mark or its name, never one of our tiles");

  // Words
  out.push(...textProblems("name", entry.name, entry.ref.kind === "addOn"));
  out.push(...textProblems("tagline", entry.tagline, true));
  out.push(...comingLineProblems(entry));

  // Category
  if (!APP_STORE_CATEGORY_IDS.includes(entry.category))
    out.push(`category "${entry.category}" is not in the shared list`);

  // Status, offers and install card, per environment
  out.push(...availabilityProblems(entry, refs));

  // Screenshots
  if ("none" in entry.screens) {
    const why = entry.screens.none;
    if (notBuilt && why !== "notBuilt")
      out.push("screens: an app Coming everywhere shows none because it is not built");
    if (!notBuilt && why === "notBuilt")
      out.push("screens: it is Live or Beta somewhere, so it needs screenshots");
    if (why === "behindTheScenes") {
      const plans = entry.requirements.plans;
      const offers = liveOffers(entry);
      const everyPlan =
        plans.length === ACADEMY_PLAN_IDS.length &&
        offers !== null &&
        offers.every((o) => o.offer === "included");
      if (!everyPlan) out.push("screens: behind the scenes only for a part of every plan");
    }
    if (why === "peopleService") {
      const kind = entry.ref.kind === "addOn" ? ADD_ONS[entry.ref.id].kind : null;
      if (kind !== "service" && kind !== "one_off")
        out.push("screens: a service of our team only for a price-book service or one-off");
    }
  } else {
    if (notBuilt) out.push("screens: an app Coming everywhere has nothing to capture yet");
    if (entry.screens.shots.length === 0) out.push("screens: no screenshot");
    for (const shot of entry.screens.shots) {
      for (const lang of STORE_LANGS)
        for (const mode of STORE_SHOT_MODES)
          if (!shot.captures.some((c) => c.lang === lang && c.mode === mode))
            out.push(`screens: "${shot.id}" lacks its ${lang} ${mode} capture`);
      for (const c of shot.captures)
        if (!c.file.startsWith("apps/academorix/docs/public/shots/"))
          out.push(`screens: "${shot.id}" ${c.lang} ${c.mode} is not a file of the docs pipeline`);
      out.push(...textProblems(`screens "${shot.id}" caption`, shot.caption, true));
      out.push(...textProblems(`screens "${shot.id}" alt`, shot.alt, true));
    }
  }

  // Plans
  const plans = entry.requirements.plans;
  for (let i = 1; i < plans.length; i++) {
    const prev = plans[i - 1];
    const here = plans[i];
    if (prev !== undefined && here !== undefined && planIndex(here) <= planIndex(prev))
      out.push("requirements: plans out of plan order or repeated");
  }
  const min = entry.requirements.minimumPlan;
  if (min !== null)
    for (const p of plans)
      if (planIndex(p) < planIndex(min))
        out.push(`requirements: ${p} is below the minimum plan ${min}`);
  if (plans.length === 0) out.push("requirements: no plan has it (an unpriced add-on stays off)");

  // Who decides
  if (!refs.permissions.includes(entry.requirements.permission))
    out.push(`permission "${entry.requirements.permission}" is not in the permission catalogue`);
  if (billed(entry) && entry.requirements.permission !== BILLING_PERMISSION)
    out.push(`permission: sold at a price or under a contract, so ${BILLING_PERMISSION} decides`);

  // What it touches, what happens if you disconnect, and where it is processed
  if (entry.access === "notBuilt") {
    if (!notBuilt)
      out.push(
        "access: an app Live or Beta somewhere discloses what it reads, changes and never touches",
      );
  } else out.push(...accessProblems(entry.access).map((p) => `access: ${p}`));
  if (!notBuilt && entry.processing.length === 0) out.push("processing: no processor named");
  const procKeys = entry.processing.map((p) => p.key);
  if (new Set(procKeys).size !== procKeys.length) out.push("processing: a processor twice");
  for (const p of entry.processing)
    if (p.country !== processingCountry(p.where))
      out.push(
        `processing: "${p.key}" country ${p.country} is not where it processes (${p.where})`,
      );

  // Partners
  const partnerKeys = entry.worksWith.map((p) => p.key);
  if (new Set(partnerKeys).size !== partnerKeys.length) out.push("worksWith: a partner twice");
  if (conn?.ownAccount && partnerKeys[0] !== conn.slug)
    out.push(`worksWith: the provider itself ("${conn.slug}") comes first`);
  for (const p of entry.worksWith)
    if (p.mark !== p.key in PROVIDER_MARKS) out.push(`worksWith: "${p.key}" mark flag is wrong`);

  // Search words
  out.push(...wordsProblems("searchWords", entry.searchWords, MIN_SEARCH_WORDS));

  rankingFields(entry, "entry", out);
  out.push(...blobProblems(entry, "entry"));
  return out.map((p) => `${entry.id}: ${p}`);
}

/**
 * The rows people wrote, against the directory and the store's add-ons; the partners' other
 * spellings and the search band's examples, against the partners the rows name.
 */
export function storeSourceProblems(sources: readonly StoreAppSource[]): string[] {
  const out: string[] = [...searchWordsProblems(sources)];
  const ids = sources.map((s) => storeAppId(s.ref));
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) out.push(`${id}: written twice`);
    seen.add(id);
  }
  for (const e of INTEGRATION_DIRECTORY)
    if (!sources.some((s) => s.ref.kind === "connection" && s.ref.slug === e.slug))
      out.push(`${e.slug}: a provider of the integrations directory has no row`);
  for (const id of STORE_ADD_ON_IDS)
    if (!sources.some((s) => s.ref.kind === "addOn" && s.ref.id === id))
      out.push(`${id}: an add-on of the store has no row`);
  for (const s of sources) {
    const id = storeAppId(s.ref);
    if (s.ref.kind === "addOn" && !STORE_ADD_ON_IDS.includes(s.ref.id))
      out.push(`${s.ref.id}: not an app of the store (the shared category list files none)`);
    for (const key of READ_ONLY_KEYS)
      if (Object.hasOwn(s, key))
        out.push(
          `${id}: writes "${key}"; status, prices, plans and install are read, never written`,
        );
    if (s.pilotFlag !== undefined && !isFlagKey(s.pilotFlag))
      out.push(`${id}: pilotFlag "${s.pilotFlag}" is not a key of the flag catalogue`);
    out.push(...blobProblems(s, id));
    if (s.name) out.push(...textProblems(`${id}: name`, s.name, true));
    out.push(...textProblems(`${id}: tagline`, s.tagline, true));
    if (s.comingTagline) out.push(...textProblems(`${id}: comingTagline`, s.comingTagline, true));
  }
  return out;
}

/** Every problem of the catalogue: the vocabularies, the rows, then each built entry. */
export function storeCatalogueProblems(
  entries: readonly StoreAppEntry[],
  refs: StoreCheckRefs,
  sources: readonly StoreAppSource[] = STORE_APP_SOURCES,
  offPage: readonly string[] = [],
): string[] {
  const out = [...vocabularyProblems(), ...storeSourceProblems(sources)];
  const missing = sources.length - offPage.length - entries.length;
  if (missing > 0) out.push(`${missing} row(s) could not be built`);
  for (const entry of entries) out.push(...storeEntryProblems(entry, refs));
  if (refs.storeInProduction)
    out.push(...storeReleaseItems(entries).map((item) => `open in production: ${item}`));
  return out;
}

/**
 * What must be true before the store opens in production: each missing capture once (with the
 * apps that show it), each app the console has no screen for, each untraced outside provider.
 */
export function storeReleaseItems(entries: readonly StoreAppEntry[]): string[] {
  const missing = new Map<string, string[]>();
  const out: string[] = [];
  for (const entry of entries) {
    if ("shots" in entry.screens)
      for (const shot of entry.screens.shots)
        for (const c of shot.captures)
          if (!c.captured) {
            const key = `${c.lang}/${c.mode}/${shot.id}`;
            missing.set(key, [...(missing.get(key) ?? []), entry.id]);
          }
    if ("none" in entry.screens && entry.screens.none === "noConsoleScreen")
      out.push(`${entry.id}: the console has no screen for it yet`);
    if (entry.untracedProvider)
      out.push(`${entry.id}: an outside provider is not in the processor catalogue yet`);
  }
  const captures = [...missing].map(
    ([key, apps]) => `capture ${key} is missing (${[...new Set(apps)].join(", ")})`,
  );
  return [...captures, ...out];
}
