import type { PublicSiteDocument, SiteLiveData, SiteLocale } from "@academorix/domain";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import type { PublicSite } from "@/src/functions/site.function";

import type { SiteQuery } from "../ctx";

/*
 * Generated pages of a revamped site (open decision G, recommended option: "bring back as generated
 * pages"): pages the academy does not write itself but that follow from what it publishes, such as
 * the trial booking hand-off (`/trial`), registration start (`/register`), one page per branch and
 * per programme. A page the academy wrote at the same path always wins. Each kind lives in its own
 * file in this folder and is listed in `./index.tsx`.
 */
export interface GeneratedInput {
  found: PublicSite & { v2: PublicSiteDocument };
  /** The visited path without the language (`/trial`, `/branches/k3`). */
  path: string;
  locale: SiteLocale;
  fallback: SiteLocale;
  /** The public live data when the page needs it (fetched once by the dispatcher), else null. */
  live: SiteLiveData | null;
  now: Date;
  /** The visited address's query (first values; the page's filters), when the route has one. */
  query?: SiteQuery;
  /** The host the visitor asked (the hub forwards its free address to its main one). */
  host?: string | null;
}

export interface GeneratedPage {
  /** A short name for tests and logs (`trial`, `branch`). */
  kind: string;
  /** Whether this kind answers `path` for this site (cheap: no fetch). */
  matches(path: string, doc: PublicSiteDocument): boolean;
  /** Whether it needs the live data to decide or draw. */
  needsLive: boolean;
  /**
   * The page, or null when it does not exist for this site (for example a branch key the live
   * data does not have): the route then answers 404.
   */
  render(input: GeneratedInput): ReactNode | null;
  /** Title, description, robots and canonical for the page, or null when it does not exist. */
  metadata(input: GeneratedInput): Metadata | null;
  /**
   * A page the site no longer has but still explains (canvas SiteGenStates "A group taken off the
   * website"): its body and metadata, or null. The route answers 404 with this body, so search
   * engines drop the address while a visitor still reads what happened (the Worker fills the 404
   * from the not-found view, which draws the same body again for `?from=<path>`).
   */
  gone?(input: GeneratedInput): { body: ReactNode; metadata: Metadata } | null;
}
