import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import type { PublicSiteDocument, SiteDocument, SiteLocale } from "@academorix/domain";
import { headers } from "next/headers";
import { cache } from "react";

import { siteTag } from "./revalidate";
import { indexableEnv } from "./seo";
import { normalizeHost } from "./site-url";
import { classicShell } from "./v2-view";

/**
 * The published site for this request's host (ADR-0021 §4–5): `GET /sites/resolve?host=` on the
 * environment's API, server side only. The host is the only input; the academy (tenant) comes
 * from marketing's host lookup, never from this app. Every miss is the same `null` (404 page).
 */
export interface PublicSite {
  academy: {
    slug: string;
    name: string;
    logoUrl: string | null;
    brandColor: string;
    defaultLocale: SiteLocale;
    /** ISO country of the academy, or null (picks `og:locale`). */
    country: string | null;
    /** The academy's brand theme; `radius` (none | sm | md | lg | full) shapes a redesigned site. */
    theme: { primary: string | null; favicon?: string | null; radius?: string | null } | null;
  };
  site: SiteDocument;
  /**
   * The one canonical host of this site (audit C1): the academy's verified custom domain when it
   * has one, else its slug host. Canonical, og:url, sitemap, hreflang and JSON-LD ids use it.
   */
  primaryHost: string;
  /** When the live copy was published (ISO), or null. */
  publishedAt: string | null;
  /** The asked host is under an apex the sites have left: redirect to `primaryHost`. */
  moved: boolean;
  /**
   * The redesigned site's public document, when the API answered `renderer: "v2"` (plan
   * sites-builder §5.2). `site` is then its classic-shaped shell (`classicShell`), so page
   * lookup, SEO, the sitemap and robots work unchanged; the page body is drawn from this.
   */
  v2?: PublicSiteDocument;
}

/** Only the production deployment may be indexed (audit C2): staging and local never are. */
export const siteIndexable = (): boolean => indexableEnv(process.env.ACADEMORIX_APP_ENV);

/**
 * Seconds a resolved site is reused before the next visit asks the API again. A publish does not
 * wait for it: marketing posts the academy's hosts to /api/revalidate, which expires their tag.
 */
const REVALIDATE_SECONDS = 60;

function apiOrigin(): string | null {
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  return mode.mode === "http" ? mode.baseURL : null;
}

/**
 * This request's host, normalised; null when it can't be a site host. `Host` only: a
 * visitor-sent X-Forwarded-Host must not choose which academy's site is shown.
 */
export async function requestHost(): Promise<string | null> {
  return normalizeHost((await headers()).get("host"));
}

/** One lookup per request (layout, metadata and page share it). */
export const getSite = cache(async (host: string | null): Promise<PublicSite | null> => {
  const origin = apiOrigin();
  if (!origin || !host) return null;
  // The API rate-limits /sites/resolve per visitor IP; a Worker subrequest names none, so pass
  // the edge-set CF-Connecting-IP on (else every visitor shares one bucket and pages 500).
  const ip = (await headers()).get("cf-connecting-ip")?.trim();
  // `accept=v2`: this Worker can draw the redesigned site; an older one never says so and is
  // served the classic copy (plan §5.2, deploy order: this Worker first, the API second).
  const res = await fetch(`${origin}/sites/resolve?host=${encodeURIComponent(host)}&accept=v2`, {
    headers: ip ? { "X-Forwarded-For": ip } : undefined,
    next: { revalidate: REVALIDATE_SECONDS, tags: [siteTag(host)] },
  });
  if (res.status === 404) return null;
  // Anything else is an outage: a 500 (not a 404) so search engines keep the pages.
  if (!res.ok) throw new Error(`sites/resolve answered ${res.status}`);
  const raw = (await res.json()) as Omit<PublicSite, "site" | "v2"> & {
    site: SiteDocument | PublicSiteDocument;
    renderer?: string;
  };
  const v2 = raw.renderer === "v2" ? (raw.site as PublicSiteDocument) : undefined;
  const { renderer: _renderer, ...found } = raw;
  // An answer without a usable primary host (an older API) falls back to the asked host.
  return {
    ...found,
    site: v2 ? classicShell(v2) : (raw.site as SiteDocument),
    ...(v2 ? { v2 } : {}),
    academy: { ...found.academy, country: found.academy.country ?? null },
    primaryHost: normalizeHost(found.primaryHost) ?? host,
    publishedAt: found.publishedAt ?? null,
    moved: found.moved === true,
  };
});

/** The site for the current request. */
export const currentSite = async () => getSite(await requestHost());
