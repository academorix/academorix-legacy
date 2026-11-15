import type {
  PublicSiteDocument,
  PublicSitePage,
  SiteLiveData,
  SiteLocale,
  SiteText,
} from "@academorix/domain";

import type { FrameLabels } from "@/lib/labels";
import type { FrameStrings } from "@/lib/strings/frame";
import type { V2Labels } from "@/lib/v2-labels";
import { tx } from "@/lib/v2-view";

/*
 * What every part of a revamped academy page reads (sites revamp, 14 Nov 2026). Built once per
 * request by `SitePage` (components/site/page.tsx) from the published public document and the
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
  labels: FrameLabels;
  v2: V2Labels;
  frame: FrameStrings;
  live: SiteLiveData | null;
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
   * the server (`readFilter` in components/site/live/model.ts checks every value). Absent in the preview.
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
