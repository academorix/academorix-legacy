import { createHmac } from "node:crypto";

import { normalizeHost } from "./site-url.function.ts";

/*
 * IndexNow on publish (SEO-T14, audit A11). Pure helpers, no Next imports, so a node test can
 * load this file. When an academy publishes, marketing posts its hosts to /api/revalidate; that
 * route then tells the IndexNow engines (Bing, Yandex and the rest share one submission) which
 * pages of the site's primary host changed, so they recrawl in minutes instead of days.
 *
 *   - Key per host, derived, never stored: HMAC-SHA256 of the host under the Worker's existing
 *     SITES_REVALIDATE_TOKEN, labelled "indexnow:" so it can never equal any other use of that
 *     token. The key is public by design (served at INDEXNOW_KEY_PATH on the host); the token
 *     cannot be recovered from it. No token = no key file and no ping.
 *   - Only what the sitemap lists: indexable published pages of the primary host, production
 *     only (the sitemap is empty elsewhere and for a "don't index" site).
 */

/** One endpoint: IndexNow engines share submissions, so Bing and Yandex both receive it. */
export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";

/** Where each host serves its key (`src/app/indexnow-key.txt/route.ts`). */
export const INDEXNOW_KEY_PATH = "/indexnow-key.txt";

/** The protocol's limit per submission. */
export const INDEXNOW_MAX_URLS = 10_000;

/** The IndexNow key of `host` (32 hex characters), or null without a token or a valid host. */
export function indexNowKey(token: string | undefined, host: string): string | null {
  const h = normalizeHost(host);
  if (!token || !h) return null;
  return createHmac("sha256", token).update(`indexnow:${h}`).digest("hex").slice(0, 32);
}

export interface IndexNowSubmission {
  url: string;
  body: string;
}

/**
 * The submission for one primary host (pure): every listed URL on that host, deduplicated and
 * capped. Null without a key or a URL. A URL on any other host is dropped (the protocol refuses
 * a list that mixes hosts).
 */
export function indexNowSubmission(o: {
  token: string | undefined;
  primaryHost: string;
  urls: readonly string[];
}): IndexNowSubmission | null {
  const host = normalizeHost(o.primaryHost);
  const key = host ? indexNowKey(o.token, host) : null;
  if (!host || !key) return null;
  const urlList: string[] = [];
  const seen = new Set<string>();
  for (const raw of o.urls) {
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      continue;
    }
    if (u.protocol !== "https:" || u.host !== host || seen.has(u.href)) continue;
    seen.add(u.href);
    urlList.push(u.href);
    if (urlList.length === INDEXNOW_MAX_URLS) break;
  }
  if (urlList.length === 0) return null;
  return {
    url: INDEXNOW_ENDPOINT,
    body: JSON.stringify({
      host,
      key,
      keyLocation: `https://${host}${INDEXNOW_KEY_PATH}`,
      urlList,
    }),
  };
}
