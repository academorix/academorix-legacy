import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import type { SiteDocument, SiteLocale } from "@academorix/domain";
import { unstable_cache } from "next/cache";
import { headers } from "next/headers";
import { cache } from "react";

import { siteTag } from "./revalidate";
import { indexableEnv } from "./seo";
import { normalizeHost } from "./site-url";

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
    theme: { primary: string | null; favicon?: string | null } | null;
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

/** The API's 404 for a host: thrown out of the cached lookup, so a miss is never stored. */
class NoSite extends Error {}

/** One lookup per request (layout, metadata and page share it). */
export const getSite = cache(async (host: string | null): Promise<PublicSite | null> => {
  const origin = apiOrigin();
  if (!origin || !host) return null;
  // The API rate-limits /sites/resolve per visitor IP; a Worker subrequest names none, so pass
  // the edge-set CF-Connecting-IP on (else every visitor shares one bucket and pages 500).
  // The API trusts that address only with our Worker's proof (the EDGE_WORKER_SHARED_SECRET
  // binding the owner sets; the API's `EdgeWorkerSharedSecret`); without it, it limits by this
  // Worker's own address.
  const ip = (await headers()).get("cf-connecting-ip")?.trim();
  const proof = process.env.EDGE_WORKER_SHARED_SECRET;
  // Cached per host only. Next's fetch cache keys on the request headers, so a per-visitor
  // X-Forwarded-For would give every visitor an entry of their own; here the key is the host and
  // the tag, and the visitor's address rides only on the request that reaches the API (a miss or
  // a refresh), which is the one the rate limit is for. Inside the cached function the fetch
  // itself is never cached. Only a found site is stored, as before (a 404 is thrown out).
  const lookup = unstable_cache(
    async (): Promise<PublicSite> => {
      const res = await fetch(`${origin}/sites/resolve?host=${encodeURIComponent(host)}`, {
        headers:
          ip && proof ? { "X-Forwarded-For": ip, "X-Academorix-Edge-Proof": proof } : undefined,
        // A redirect must never carry the proof header to another host.
        redirect: "manual",
      });
      if (res.status === 404) throw new NoSite();
      // Anything else is an outage: a 500 (not a 404) so search engines keep the pages.
      if (!res.ok) throw new Error(`sites/resolve answered ${res.status}`);
      return (await res.json()) as PublicSite;
    },
    ["sites-resolve", origin, host],
    { revalidate: REVALIDATE_SECONDS, tags: [siteTag(host)] },
  );
  let found: PublicSite;
  try {
    found = await lookup();
  } catch (e) {
    if (e instanceof NoSite) return null;
    throw e;
  }
  // An answer without a usable primary host (an older API) falls back to the asked host.
  return {
    ...found,
    academy: { ...found.academy, country: found.academy.country ?? null },
    primaryHost: normalizeHost(found.primaryHost) ?? host,
    publishedAt: found.publishedAt ?? null,
    moved: found.moved === true,
  };
});

/** The site for the current request. */
export const currentSite = async () => getSite(await requestHost());
