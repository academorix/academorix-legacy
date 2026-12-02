/**
 * The compare pages (ACA-3094, CTO option B for ACA-2795): Academorix beside Spond, 360Player,
 * TeamSnap and Tamarran, one page each at `/compare/<slug>`, and the hub at `/compare`.
 *
 * Two columns, two sources, never mixed:
 *
 *   - Academorix: the one shared column of `compare-column.constant.ts`, read through
 *     `getAcademorixColumn` (development's landing truth and settled claims: price and plan tokens,
 *     "Prices exclude VAT", sign-up open, the store listings, `production-config.function.ts`, `INTEGRATIONS`,
 *     `DATA_LOCATION`). Nothing in this module says anything about Academorix.
 *   - The other product: `COMPETITOR_FACTS`, one fact per topic, each with the public page it was
 *     read from and the date. A topic with no cited fact is a placeholder for the legal re-read;
 *     a fact is never invented. No competitor fact has a cited public source in the repository yet,
 *     so every competitor cell is a placeholder today.
 *
 * The claims rule (owner, FIG-88, 2 Dec, ACA-3056 / ACA-3094): a claim about a competitor goes live
 * only with a dated public source, an `https://` page and the `YYYY-MM-DD` day it was read or
 * published there (`citationProblems`). A claim missing either is cut, never reworded into a softer
 * one: `competitorCell` shows the neutral placeholder for it, and `compare-claims-cited.test.mjs`
 * fails while one is in `COMPETITOR_FACTS`. The connecting words (`compare-words.constant.ts`) name
 * a competitor only through `{name}` and say nothing about it.
 *
 * Publishing: `COMPARE_PUBLISHED` is the one gate, false for every page. While a page is not
 * published it answers 404 (a draft-mode preview still renders it, `noindex`), the hub lists only
 * published pages, and nothing links to either. A page may be published only when every topic has
 * a cited fact (`isPublishable`, held by `compare-column-sources.test.mjs`) and counsel has re-read
 * both columns; publishing one also adds it to `src/app/sitemap.ts` and `route-urls.baseline.txt`.
 */
import type { Locale } from "../../../functions/i18n/locale.function";
import { COMPARE_TOPICS, type CompareTopic } from "./compare-column.constant";
import { COMPARE_COPY, type CompareCopy } from "./compare-words.constant";

/** The other products the compare pages are written for. */
export type CompetitorId = "spond" | "360player" | "teamsnap" | "tamarran";

/** Every competitor, in the order the hub lists them. */
export const COMPETITOR_IDS = [
  "spond",
  "360player",
  "teamsnap",
  "tamarran",
] as const satisfies readonly CompetitorId[];

/** One other product: its page's slug and its name as its owner writes it. */
export interface Competitor {
  readonly id: CompetitorId;
  /** The last segment of the page's path (`/compare/<slug>`). */
  readonly slug: string;
  /** The product's name, in every language (a name is not translated). */
  readonly name: string;
}

export const COMPETITORS: Readonly<Record<CompetitorId, Competitor>> = {
  spond: { id: "spond", slug: "spond", name: "Spond" },
  "360player": { id: "360player", slug: "360player", name: "360Player" },
  teamsnap: { id: "teamsnap", slug: "teamsnap", name: "TeamSnap" },
  tamarran: { id: "tamarran", slug: "tamarran", name: "Tamarran" },
};

/** The public page a competitor fact was read from. */
export interface CompetitorSource {
  /** An `https://` address of the product's own public page (pricing, features, help). */
  readonly url: string;
  /** The day the fact was read there (`YYYY-MM-DD`). */
  readonly checkedOn: string;
}

/** One competitor fact: its words (English) and where it was read. */
export interface CompetitorFact {
  readonly text: string;
  readonly source: CompetitorSource;
}

/** Competitor facts by product and topic (the shape of `COMPETITOR_FACTS`). */
export type CompetitorFacts = Readonly<
  Record<CompetitorId, Readonly<Partial<Record<CompareTopic, CompetitorFact>>>>
>;

/**
 * Every cited competitor fact, by product and topic. Empty: no fact about these products has a
 * cited public source in the repository yet (ACA-3094), so none is written; the legal re-read adds
 * each with its source.
 */
export const COMPETITOR_FACTS: CompetitorFacts = {
  spond: {},
  "360player": {},
  teamsnap: {},
  tamarran: {},
};

/** A competitor cell: a cited fact, or a placeholder for the legal re-read. */
export type CompetitorCell =
  | { readonly kind: "fact"; readonly fact: CompetitorFact }
  | { readonly kind: "placeholder" };

/** Today in UTC, as `YYYY-MM-DD`. */
const todayUtc = (): string => new Date().toISOString().slice(0, 10);

/** True for a `YYYY-MM-DD` that names a real calendar day. */
function isCalendarDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

/** True for an `https://` address with a host name (a public page, not a path or a draft). */
function isPublicHttps(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.includes(".");
  } catch {
    return false;
  }
}

/**
 * Why a competitor claim may not be shown: no words, no `https://` public source, no `YYYY-MM-DD`
 * day it was read or published there, or a day after `today`. Empty when the claim is cited and
 * may go live. Takes `unknown` so a check can hand it a fact missing a field.
 */
export function citationProblems(fact: unknown, today: string = todayUtc()): readonly string[] {
  const f = (fact ?? {}) as {
    readonly text?: unknown;
    readonly source?: { readonly url?: unknown; readonly checkedOn?: unknown } | null;
  };
  const problems: string[] = [];
  if (typeof f.text !== "string" || f.text.trim() === "") problems.push("no words");
  const url = f.source?.url;
  if (typeof url !== "string" || !isPublicHttps(url)) problems.push("no https:// public source");
  const day = f.source?.checkedOn;
  if (typeof day !== "string" || !isCalendarDay(day)) problems.push("no YYYY-MM-DD date");
  else if (day > today) problems.push(`a date after today (${day})`);
  return problems;
}

/** Every uncited claim in `facts`, as `<product> <topic>: <problem>` (empty when all are cited). */
export function uncitedCompetitorFacts(
  facts: CompetitorFacts = COMPETITOR_FACTS,
  today: string = todayUtc(),
): readonly string[] {
  return COMPETITOR_IDS.flatMap((id) =>
    Object.entries(facts[id] ?? {}).flatMap(([topic, fact]) =>
      citationProblems(fact, today).map((problem) => `${id} ${topic}: ${problem}`),
    ),
  );
}

/**
 * The competitor cell of one topic: the fact only while it is cited (a dated public source);
 * otherwise the neutral placeholder, so an uncited claim is never shown.
 */
export function competitorCell(
  id: CompetitorId,
  topic: CompareTopic,
  facts: CompetitorFacts = COMPETITOR_FACTS,
): CompetitorCell {
  const fact = facts[id]?.[topic];
  return fact && citationProblems(fact).length === 0
    ? { kind: "fact", fact }
    : { kind: "placeholder" };
}

/** True when every topic of a page has a cited fact: the condition for publishing it. */
export const isPublishable = (
  id: CompetitorId,
  facts: CompetitorFacts = COMPETITOR_FACTS,
): boolean => COMPARE_TOPICS.every((topic) => competitorCell(id, topic, facts).kind === "fact");

/** The publish gate of each page (all false until counsel's re-read, ACA-3094). */
export const COMPARE_PUBLISHED: Readonly<Record<CompetitorId, boolean>> = {
  spond: false,
  "360player": false,
  teamsnap: false,
  tamarran: false,
};

/** The pages that are published. */
export const publishedCompetitors = (): readonly CompetitorId[] =>
  COMPETITOR_IDS.filter((id) => COMPARE_PUBLISHED[id]);

/** The competitor a slug names, or null. */
export const competitorBySlug = (slug: string): Competitor | null =>
  COMPETITOR_IDS.map((id) => COMPETITORS[id]).find((c) => c.slug === slug) ?? null;

/** The hub's path. */
export const COMPARE_PATH = "/compare";

/** A page's path. */
export const comparePath = (id: CompetitorId): string => `${COMPARE_PATH}/${COMPETITORS[id].slug}`;

/** The copy of a language: its own where written (English, Arabic), English otherwise. */
export const compareCopy = (locale: Locale): CompareCopy =>
  locale === "ar" ? COMPARE_COPY.ar : COMPARE_COPY.en;

/** The languages with copy of their own (English, Arabic); any other is `noindex` even once published. */
export const COMPARE_OWN_COPY_LOCALES = ["en", "ar"] as const satisfies readonly Locale[];

/** True when a language reads its own copy; any other is `noindex` even once published. */
export const hasOwnCompareCopy = (locale: Locale): boolean =>
  (COMPARE_OWN_COPY_LOCALES as readonly Locale[]).includes(locale);
