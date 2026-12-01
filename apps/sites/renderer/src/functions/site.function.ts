import { randomUUID } from "node:crypto";

import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import {
  cleanAcademyMark,
  type SiteHoldingWire,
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

import { rememberOutageWords } from "./outage.function";
import { outageCopies, withOutageCopy } from "../constants/outage-copy.constant";
import { keptWordsFor, wordsForHost } from "./last-good-words.function";
import { siteTag, WORDS_TAG } from "./revalidate.function";
import { indexableEnv } from "./seo.function";
import { SITE_ACCESS_HEADER, SITE_ACCESS_VALUE } from "./site-access.function";
import { normalizeHost } from "./site-url.function";
import { classicShell } from "./v2-view.function";
import type { SiteWordsData } from "./words.function";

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
 * (src/functions/last-good-words.function.ts): one academy's words are never drawn on another academy's site.
 *
 * Only a PUBLIC (live) answer is ever kept, and never served once the host may have stopped being
 * public (site-visibility), in ANY isolate: each copy is kept under the host's stamp in the shared
 * data cache (`siteStamp`, src/constants/outage-copy.constant.ts), which every purge of the host makes anew, so a copy
 * kept before a mode switch's purge is dropped wherever it is, not only in the one isolate the
 * purge reached. It is also forgotten at once when the API answers the host is not live (a miss,
 * or its holding page) and when a purge reaches this isolate (`forgetSite`, /api/revalidate). With
 * no shared data cache (the page cache off: every read makes a new stamp) no copy is ever served:
 * an outage shows the outage page. So a site switched to coming soon, password or maintenance never
 * serves its old public copy during an outage.
 */
const lastGood = outageCopies<ResolvedSite>();

/**
 * The host's stamp (src/constants/outage-copy.constant.ts): a random value the shared data cache keeps under the
 * host's tag only (`site:<host>`, never the words tag), made anew whenever a purge expires that tag
 * or the entry is gone. Null when the shared cache can't be read: no copy is then kept or served.
 */
async function siteStamp(origin: string, host: string): Promise<string | null> {
  try {
    return await unstable_cache(async () => randomUUID(), ["sites-stamp", origin, host], {
      revalidate: false,
      tags: [siteTag(host)],
    })();
  } catch {
    return null;
  }
}

/** Drop the kept outage copy of `host` (a mode switch or publish purged it; it is not live). */
export function forgetSite(host: string): void {
  lastGood.delete(host);
}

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

/**
 * This visitor's access value for a password-mode site: set by the Worker from the site's one
 * cookie (src/functions/site-access.function.ts), a well-formed value only. The API checks it; this app never does.
 */
export async function requestAccess(): Promise<string | null> {
  const v = (await headers()).get(SITE_ACCESS_HEADER)?.trim();
  return v && SITE_ACCESS_VALUE.test(v) ? v : null;
}

/** The body of a found `/sites/resolve` answer (the cached lookup and the unlocked read share it). */
const readResolved = async (res: Response): Promise<ResolvedSite> =>
  (await res.json()) as ResolvedSite;

/**
 * A site this visitor sees only through their access value (password mode) is never listed: it
 * is drawn as "don't index" everywhere (pages, robots.txt, the sitemap, llms.txt, JSON-LD), which
 * every one of those already reads from `seo.noIndex`.
 */
function unlisted(raw: ResolvedSite): ResolvedSite {
  return { ...raw, site: { ...raw.site, seo: { ...raw.site.seo, noIndex: true } } };
}

/** One lookup per request (layout, metadata and page share it). */
export const getSite = cache(async (host: string | null): Promise<PublicSite | null> =>
  lookupSite(host),
);

async function lookupSite(host: string | null): Promise<PublicSite | null> {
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
      return readResolved(res);
    },
    ["sites-resolve", origin, host],
    { revalidate: REVALIDATE_SECONDS, tags: [siteTag(host), WORDS_TAG] },
  );
  // The stamp is read BEFORE the answer: a purge between the two leaves the kept copy with the
  // older stamp, so it is dropped, never kept as current (src/constants/outage-copy.constant.ts).
  const stamp = await siteStamp(origin, host);
  let raw: ResolvedSite;
  try {
    // An outage serves the last good copy this Worker holds while the host's stamp is unchanged
    // (no purge since: still public); else, or with none, it is a 500 as before.
    raw = await withOutageCopy(lastGood, host, stamp, lookup, (e) => !(e instanceof NoSite));
  } catch (e) {
    if (!(e instanceof NoSite)) throw e;
    // Not live for the public (site-visibility): the copy kept for an outage goes at once (a
    // site switched away from live never serves it again). A password-mode site answers a
    // visitor whose access value the API accepts. That answer is theirs: never cached, never
    // kept for an outage, and drawn as "don't index".
    forgetSite(host);
    const access = await requestAccess();
    const unlocked = access ? await unlockedSite(origin, host, ip, proof, access) : null;
    if (!unlocked) return null;
    raw = unlisted(unlocked);
  }
  // The words ride with the document. An answer without them (an older API) is an outage for this
  // host: its own last good copy, else a 500 (the outage page). Never another host's words.
  const words = wordsForHost(host, raw.words);
  if (!words) throw new Error("sites/resolve answered without the word catalogue");
  // The edge copy of the outage page's phrases (src/functions/outage.function.ts): the Worker reads it when a visit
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
}

/**
 * A password-mode site for this visitor: `GET /sites/resolve` with their access value, which the
 * API checks (signature, expiry, academy, the current password). Never cached (the answer is this
 * visitor's) and never kept for an outage; null when the API refuses it.
 */
async function unlockedSite(
  origin: string,
  host: string,
  ip: string | undefined,
  proof: string | undefined,
  access: string,
): Promise<ResolvedSite | null> {
  const res = await fetch(`${origin}/sites/resolve?host=${encodeURIComponent(host)}&accept=v2`, {
    headers: {
      ...(ip && proof ? { "X-Forwarded-For": ip, "X-Academorix-Edge-Proof": proof } : {}),
      "X-Site-Access": access,
    },
    // A redirect must never carry the proof header or the access value to another host.
    redirect: "manual",
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`sites/resolve answered ${res.status}`);
  return readResolved(res);
}

/** The site for the current request. */
export const currentSite = async () => getSite(await requestHost());

// --- the holding page (site visibility) ------------------------------------------------------------

/**
 * A site that is not live (coming soon, password, maintenance; marketing site-visibility.ts): what
 * its holding page shows. `/sites/holding` answers only the academy's public branding, its sport
 * keys and the contact details typed for this page; the words as for a site.
 */
export type HoldingSite = Omit<SiteHoldingWire, "words"> & { words: SiteWordsData };

const HOLDING_MODES: readonly string[] = ["coming_soon", "password", "maintenance"];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** The answer is a holding page this app can draw (checked, never assumed). */
function isHoldingWire(v: unknown): v is SiteHoldingWire {
  if (!isRecord(v) || !isRecord(v.academy) || !isRecord(v.contact)) return false;
  return (
    typeof v.mode === "string" &&
    HOLDING_MODES.includes(v.mode) &&
    typeof v.academy.slug === "string" &&
    typeof v.academy.name === "string" &&
    typeof v.academy.brandColor === "string" &&
    typeof v.academy.defaultLocale === "string" &&
    typeof v.primaryHost === "string" &&
    typeof v.timeZone === "string" &&
    typeof v.notify === "boolean" &&
    typeof v.moved === "boolean" &&
    Array.isArray(v.sports) &&
    v.sports.every((x) => typeof x === "string") &&
    isRecord(v.words)
  );
}

/**
 * The holding page of a host whose site is not live, else null (a live site, an unknown host, an
 * older API without the route). Cached per host like the site itself and purged with it (the
 * academy's mode change purges its hosts). One lookup per request.
 */
export const getHolding = cache(async (host: string | null): Promise<HoldingSite | null> => {
  const origin = apiOrigin();
  if (!origin || !host) return null;
  const ip = (await headers()).get("cf-connecting-ip")?.trim();
  const proof = process.env.EDGE_WORKER_SHARED_SECRET;
  const lookup = unstable_cache(
    async (): Promise<SiteHoldingWire> => {
      const res = await fetch(`${origin}/sites/holding?host=${encodeURIComponent(host)}`, {
        headers: ip && proof ? { "X-Forwarded-For": ip, "X-Academorix-Edge-Proof": proof } : {},
        redirect: "manual",
      });
      if (res.status === 404) throw new NoSite();
      if (!res.ok) throw new Error(`sites/holding answered ${res.status}`);
      const body: unknown = await res.json();
      if (!isHoldingWire(body))
        throw new Error("sites/holding answered a shape this site can't draw");
      return body;
    },
    ["sites-holding", origin, host],
    { revalidate: REVALIDATE_SECONDS, tags: [siteTag(host), WORDS_TAG] },
  );
  let held: SiteHoldingWire;
  try {
    held = await lookup();
  } catch (e) {
    if (e instanceof NoSite) return null;
    throw e;
  }
  // The host has a holding page, so it is not live: never its old public copy in an outage.
  forgetSite(host);
  // The words of this host only (never another academy's); none is an outage (the outage page).
  const words = wordsForHost(host, held.words);
  if (!words) throw new Error("sites/holding answered without the word catalogue");
  rememberOutageWords(words.words);
  return { ...held, words };
});

/** The holding page for the current request, when its site is not live (else null). */
export async function currentHolding(): Promise<HoldingSite | null> {
  const host = await requestHost();
  if (await getSite(host)) return null;
  return getHolding(host);
}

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
