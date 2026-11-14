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
  academy: { name: string; logo: string | null };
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
}

/** A plain section's ground: the page colour or the raised band. */
export type Surface = "base" | "raised";

/** The academy's words in the visited language, falling back to the default language. */
export const t = (ctx: Pick<SiteCtx, "locale" | "fallback">, v: SiteText | null | undefined) =>
  tx(v, ctx.locale, ctx.fallback);
