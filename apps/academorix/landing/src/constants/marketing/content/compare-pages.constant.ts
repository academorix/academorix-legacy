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

/**
 * Every cited competitor fact, by product and topic. Empty: no fact about these products has a
 * cited public source in the repository yet (ACA-3094), so none is written; the legal re-read adds
 * each with its source.
 */
export const COMPETITOR_FACTS: Readonly<
  Record<CompetitorId, Readonly<Partial<Record<CompareTopic, CompetitorFact>>>>
> = {
  spond: {},
  "360player": {},
  teamsnap: {},
  tamarran: {},
};

/** A competitor cell: a cited fact, or a placeholder for the legal re-read. */
export type CompetitorCell =
  | { readonly kind: "fact"; readonly fact: CompetitorFact }
  | { readonly kind: "placeholder" };

/** The competitor cell of one topic. */
export function competitorCell(id: CompetitorId, topic: CompareTopic): CompetitorCell {
  const fact = COMPETITOR_FACTS[id][topic];
  return fact ? { kind: "fact", fact } : { kind: "placeholder" };
}

/** True when every topic of a page has a cited fact: the condition for publishing it. */
export const isPublishable = (id: CompetitorId): boolean =>
  COMPARE_TOPICS.every((topic) => competitorCell(id, topic).kind === "fact");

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

/** True when a language reads its own copy; any other is `noindex` even once published. */
export const hasOwnCompareCopy = (locale: Locale): boolean => locale === "en" || locale === "ar";
