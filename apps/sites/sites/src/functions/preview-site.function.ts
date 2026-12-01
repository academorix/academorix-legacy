import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import type {
  PublicPolicies,
  PublicSiteDocument,
  SiteLiveData,
  SiteTerms,
} from "@academorix/domain";
import { headers } from "next/headers";
import { cache } from "react";

import { isConsoleOrigin, isPreviewToken } from "./preview.function";
import { extrasForHost, type PublicSite } from "./site.function";
import { normalizeHost } from "./site-url.function";
import { classicShell } from "./v2-view.function";
import { hasWords, type SiteWordsData } from "./words.function";

/**
 * The Website editor's draft for this host, as the preview grant's member may see it, through a 60 s view handle (plan
 * sites-builder §10): `GET /sites/preview?host=` with the token in `X-Preview-Token`. The API
 * checks that the token's academy is the host's, re-checks the member's permission, and answers
 * the draft's public view with live data for the draft's choices; an unknown, expired or ended
 * token is `not_found` (null here, a plain 404 page).
 */
export interface PreviewSite {
  /** Shaped like a published v2 site, so the v2 components draw it unchanged. */
  found: PublicSite & { v2: PublicSiteDocument };
  live: SiteLiveData | null;
  /** The one console origin the token was minted for (frame-ancestors, the bridge's target). */
  consoleOrigin: string;
}

/** The API answer (`/sites/resolve` v2 fields, plus the draft's live data and the console origin). */
interface PreviewWire extends Partial<
  Omit<PublicSite, "site" | "v2" | "words" | "terms" | "policies" | "academyMark">
> {
  words?: SiteWordsData;
  terms?: SiteTerms;
  policies?: PublicPolicies;
  academy: PublicSite["academy"];
  site: PublicSiteDocument;
  renderer?: string;
  live?: SiteLiveData | null;
  consoleOrigin?: string;
}

/** One lookup per request and token (layout, metadata and page share it). Never cached. */
export const getPreview = cache(
  async (host: string | null, token: string): Promise<PreviewSite | null> => {
    const mode = resolveApiMode(
      process.env.ACADEMORIX_API_URL,
      undefined,
      resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
    );
    if (mode.mode !== "http" || !host || !isPreviewToken(token)) return null;
    // Per visitor IP, like resolve: the edge-set address, never the Worker's own.
    const ip = (await headers()).get("cf-connecting-ip")?.trim();
    // The view handle (60 s, never the editor's token) goes in a header only, never a query.
    const res = await fetch(`${mode.baseURL}/sites/preview?host=${encodeURIComponent(host)}`, {
      headers: { "X-Preview-Token": token, ...(ip ? { "X-Forwarded-For": ip } : {}) },
      cache: "no-store",
    });
    if (res.status === 404) return null;
    // An outage is a 500, not a 404: the editor shows the preview failed rather than "gone".
    // (Nothing is logged here: the message names neither the path nor the token.)
    if (!res.ok) throw new Error(`sites/preview answered ${res.status}`);
    const raw = (await res.json()) as PreviewWire;
    // Only the redesigned renderer has a preview, and only for a console of this environment.
    if (raw.renderer !== "v2" || !raw.site || !raw.academy) return null;
    if (!isConsoleOrigin(raw.consoleOrigin, process.env.ACADEMORIX_APP_ENV)) return null;
    // The words, terms and policies are the published ones: the answer's own, else the host's.
    const own = await extrasForHost(host);
    const extras = hasWords(raw.words)
      ? {
          words: raw.words,
          terms: raw.terms ?? { trial: null, vat: null },
          policies: raw.policies ?? {},
        }
      : own;
    if (!extras) throw new Error("sites/preview answered without the word catalogue");
    return {
      found: {
        ...extras,
        // The Verified academy mark is the published site's (a draft changes no verification).
        academyMark: own?.academyMark ?? null,
        academy: { ...raw.academy, country: raw.academy.country ?? null },
        site: classicShell(raw.site),
        v2: raw.site,
        primaryHost: normalizeHost(raw.primaryHost) ?? host,
        publishedAt: null,
        moved: false,
      },
      live: raw.live ?? null,
      consoleOrigin: raw.consoleOrigin,
    };
  },
);
