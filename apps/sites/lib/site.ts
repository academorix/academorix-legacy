import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import {
  cleanAcademyMark,
  type PublicPolicies,
  type PublicSiteDocument,
  type SiteAcademyMark,
  type SiteDocument,
  type SiteLocale,
  type SiteTerms,
} from "@academorix/domain";
import { unstable_cache } from "next/cache";
import { headers } from "next/headers";
import { cache } from "react";

import { rememberOutageWords } from "./outage";
import { keptWordsFor, wordsForHost } from "./last-good-words";
import { siteTag, WORDS_TAG } from "./revalidate";
import { indexableEnv } from "./seo";
import { normalizeHost } from "./site-url";
import { classicShell } from "./v2-view";
import type { SiteWordsData } from "./words";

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
  /**
   * Every word the site says (the platform's word catalogue with this academy's overrides applied),
   * served beside the document; the last good copy is used when the API can't be reached.
   */
  words: SiteWordsData;
  /** What a visitor may be told about money, from the academy's records (a trial, VAT). */
  terms: SiteTerms;
  /** The policies the academy has published (privacy, refunds, terms). */
  policies: PublicPolicies;
  /**
   * The server's Verified academy mark with the day it was last checked (domain site-marks.ts),
   * only while the verification source says verified: the header and footer chip on every page
   * reads it. Null = no mark, no chip. Never worked out here.
   */
  academyMark: SiteAcademyMark | null;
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

/**
 * The last answer of each host, kept for an outage (this isolate). Its words are kept per host too
 * (lib/last-good-words.ts): one academy's words are never drawn on another academy's site.
 */
const lastGood = new Map<string, ResolvedSite>();

/** The API's 404 for a host: thrown out of the cached lookup, so a miss is never stored. */
class NoSite extends Error {}

/** What /sites/resolve answers: the classic document, or the v2 one when `renderer` says so. */
type ResolvedSite = Omit<
  PublicSite,
  "site" | "v2" | "words" | "terms" | "policies" | "academyMark"
> & {
  academyMark?: unknown;
  words?: SiteWordsData;
  terms?: SiteTerms;
  policies?: PublicPolicies;
  site: SiteDocument | PublicSiteDocument;
  renderer?: string;
};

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
  // `accept=v2`: this Worker can draw the redesigned site; an older one never says so and is
  // served the classic copy (plan §5.2, deploy order: this Worker first, the API second).
  const lookup = unstable_cache(
    async (): Promise<ResolvedSite> => {
      const res = await fetch(
        `${origin}/sites/resolve?host=${encodeURIComponent(host)}&accept=v2`,
        {
          headers:
            ip && proof ? { "X-Forwarded-For": ip, "X-Academorix-Edge-Proof": proof } : undefined,
          // A redirect must never carry the proof header to another host.
          redirect: "manual",
        },
      );
      if (res.status === 404) throw new NoSite();
      // Anything else is an outage: a 500 (not a 404) so search engines keep the pages.
      if (!res.ok) throw new Error(`sites/resolve answered ${res.status}`);
      return (await res.json()) as ResolvedSite;
    },
    ["sites-resolve", origin, host],
    { revalidate: REVALIDATE_SECONDS, tags: [siteTag(host), WORDS_TAG] },
  );
  let raw: ResolvedSite;
  try {
    raw = await lookup();
    lastGood.set(host, raw);
  } catch (e) {
    if (e instanceof NoSite) return null;
    // An outage serves the last good copy this Worker holds (the cache keeps its own beside it);
    // with none, it is a 500 as before.
    const kept = lastGood.get(host);
    if (!kept) throw e;
    raw = kept;
  }
  // The words ride with the document. An answer without them (an older API) is an outage for this
  // host: its own last good copy, else a 500 (the outage page). Never another host's words.
  const words = wordsForHost(host, raw.words);
  if (!words) throw new Error("sites/resolve answered without the word catalogue");
  // The edge copy of the outage page's phrases (lib/outage.ts): the Worker reads it when a visit
  // can not be drawn at all.
  rememberOutageWords(words.words);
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
    words,
    terms: found.terms ?? { trial: null, vat: null },
    policies: found.policies ?? {},
    // Only the mark and its day survive; anything else, or an older API's silence, is no chip.
    academyMark: v2 ? cleanAcademyMark(found.academyMark) : null,
  };
});

/** The site for the current request. */
export const currentSite = async () => getSite(await requestHost());

/**
 * The words, money terms and policies of a host that has no published site to carry them (the
 * editor's preview of an academy that has not published yet): the host's own copy when it has
 * one, else this host's own last good words with no terms and no policies (never another host's).
 */
export async function extrasForHost(
  host: string | null,
): Promise<Pick<PublicSite, "words" | "terms" | "policies" | "academyMark"> | null> {
  let own: PublicSite | null = null;
  try {
    own = await getSite(host);
  } catch {
    own = null;
  }
  if (own)
    return {
      words: own.words,
      terms: own.terms,
      policies: own.policies,
      academyMark: own.academyMark,
    };
  const kept = keptWordsFor(host);
  return kept
    ? { words: kept, terms: { trial: null, vat: null }, policies: {}, academyMark: null }
    : null;
}
