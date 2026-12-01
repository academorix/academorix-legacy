import type {
  PublicSiteDocument,
  PublicSitePage,
  SiteAcademyMark,
  SiteLiveData,
  SiteLocale,
  SiteTerms,
  SiteText,
} from "@academorix/domain";

import { tx } from "@/src/functions/v2-view.function";
import {
  wordsFor,
  type FrameLabels,
  type FrameStrings,
  type SiteWordsData,
  type V2Labels,
  type Words,
} from "@/src/functions/words.function";

/*
 * What every part of a revamped academy page reads (sites revamp, 14 Nov 2026). Built once per
 * request by `SitePage` (src/components/site/page.tsx) from the published public document and the
 * live data; server components only receive it as a prop. Nothing here is a person's data: the
 * document's words are the academy's own, the live items are what it chose to show.
 */
export interface SiteCtx {
  doc: PublicSiteDocument;
  page: PublicSitePage;
  locale: SiteLocale;
  /** The site's default language: a missing translation falls back to it. */
  fallback: SiteLocale;
  /** The languages the site is published in, the visited one included. */
  languages: SiteLocale[];
  /** Every word the site says in the visited language, from the backend's word catalogue. */
  words: Words;
  labels: FrameLabels;
  v2: V2Labels;
  frame: FrameStrings;
  /**
   * What a visitor may be told about money, from the academy's records (a trial free or priced,
   * the VAT note). A claim about the academy's business is read from here, never from a phrase.
   */
  terms: SiteTerms;
  live: SiteLiveData | null;
  /**
   * The server's Verified academy mark with its day, the shell data every page reads
   * (`/sites/resolve` `academyMark`; the live data's mark stands in where the shell has none,
   * the editor's preview). Null or absent: no mark, no chip anywhere. Never worked out here.
   */
  mark?: SiteAcademyMark | null;
  /** The time of this request (lists show what is still to come). */
  now: Date;
  /** `brand`: the academy's colour (a staff drawn character's kit), when known. */
  academy: { name: string; logo: string | null; brand?: string | null };
  /**
   * The site's own origin on its primary host (`https://elitesports.sites.academorix.com`), for the
   * few absolute links a page prints (the app page's QR code); absent in a widget frame.
   */
  origin?: string;
  /** The path of the visited page (`/`, `/programmes`), for "current page" marks. */
  path: string;
  /** The not-found view: no link is the current page. */
  missing?: boolean;
  /** The editor's preview (`/~preview/…`): links stay inside the draft. */
  preview?: boolean;
  /**
   * The ground of each plain section of the page by section id (page.tsx `planSurfaces`): base or
   * raised, so a page alternates its surfaces. A section that is not in it keeps its own tone.
   */
  surfaces?: ReadonlyMap<string, Surface>;
  /**
   * The visited address's query, first value of each parameter (the route's `searchParams`): the
   * sport, branch and age filters of the live sections and the gallery's page are read from it on
   * the server (`readFilter` in src/components/site/live/model.ts checks every value). Absent in the preview.
   */
  query?: SiteQuery;
}

/** A page's query parameters: name to its first value. */
export type SiteQuery = Readonly<Record<string, string>>;

/** The route's `searchParams` as a `SiteQuery`: first values only, names and values bounded. */
export function siteQuery(
  params: Record<string, string | string[] | undefined> | null | undefined,
): SiteQuery {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params ?? {}).slice(0, 12)) {
    const first = Array.isArray(v) ? v[0] : v;
    if (typeof first === "string" && /^[a-z]{1,12}$/.test(k)) out[k] = first.slice(0, 64);
  }
  return out;
}

/** A plain section's ground: the page colour or the raised band. */
export type Surface = "base" | "raised";

/** The academy's words in the visited language, falling back to the default language. */
export const t = (ctx: Pick<SiteCtx, "locale" | "fallback">, v: SiteText | null | undefined) =>
  tx(v, ctx.locale, ctx.fallback);

/** The word groups of a context in `locale`, from the catalogue the site data carries. */
export function ctxWords(
  site: { words: SiteWordsData; terms: SiteTerms; academyMark?: SiteAcademyMark | null },
  locale: SiteLocale,
): Pick<SiteCtx, "words" | "labels" | "v2" | "frame" | "terms" | "mark"> {
  const words = wordsFor(site.words, locale);
  return {
    words,
    labels: words.labels,
    v2: words.v2,
    frame: words.frame,
    terms: site.terms,
    mark: site.academyMark ?? null,
  };
}

/**
 * The academy's mark for a page: the shell's (`ctx.mark`), else a verified one in the live data
 * (the editor's preview). Only a verified academy has one.
 */
export const academyMark = (ctx: Pick<SiteCtx, "mark" | "live">): SiteAcademyMark | null =>
  ctx.mark ?? (ctx.live?.marks?.academy.verified ? ctx.live.marks.academy : null);
