import { createHash } from "node:crypto";

/**
 * IndexNow for the landing (ACA-2874 item 2). Pure helpers with no Next imports, so a node test
 * (`scripts/__tests__/indexnow.test.mjs`) and the post-deploy script (`scripts/indexnow-ping.mjs`) load this
 * file directly. After a production deploy of the landing, the pages that changed (the sitemap
 * before the deploy compared with the sitemap after it) are submitted to the IndexNow engines
 * (Bing, Yandex and the rest share one submission), so they recrawl in minutes instead of days.
 *
 *   - The key is a public verification token, not a secret: derived from the site's host, served
 *     as plain text at INDEXNOW_KEY_PATH (`app/indexnow-key.txt/route.ts`) and named as
 *     `keyLocation` in every submission. Nothing in this file is read from a secret.
 *   - Production only, failing closed: a submission exists only for the exact environment name
 *     "prod" on a production host. Dev, staging, preview, an unset value or any other spelling
 *     give none. The network is reached only by the workflow step (`indexNowMayPost`).
 *   - Only what the sitemap lists: indexable pages of this host, never a person or a child (the
 *     sitemap names public pages and nothing else).
 */

/** One endpoint: IndexNow engines share submissions, so Bing and Yandex both receive it. */
export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";

/** Where the landing serves its key (`app/indexnow-key.txt/route.ts`), passed as `keyLocation`. */
export const INDEXNOW_KEY_PATH = "/indexnow-key.txt";

/** The protocol's limit of URLs per submission. */
export const INDEXNOW_MAX_URLS = 10_000;

/** The only environment name that may submit (the workflow's DEPLOY_TARGET for production). */
export const INDEXNOW_PROD_ENV = "prod";

/** The production hosts of the landing (the `INDEXABLE` origins of `src/functions/marketing/site.function.ts`). */
export const INDEXNOW_PROD_HOSTS: readonly string[] = ["academorix.com", "www.academorix.com"];

/** One `<url>` of a sitemap: its address and its `lastmod` text, or null when it has none. */
export interface SitemapEntry {
  url: string;
  lastModified: string | null;
}

/** What is posted to the IndexNow endpoint: the endpoint, and the JSON body. */
export interface IndexNowSubmission {
  url: string;
  body: string;
}

/**
 * The host (with a port, lower case) of an absolute https URL, or null when `siteUrl` is not one.
 *
 * @param siteUrl - The site origin, for example `https://academorix.com`.
 */
export function siteHost(siteUrl: string): string | null {
  try {
    const u = new URL(siteUrl);
    return u.protocol === "https:" ? u.host : null;
  } catch {
    return null;
  }
}

/**
 * The IndexNow key of a host: 32 hex characters, derived from the host and nothing else. Public by
 * design (anyone can fetch it at INDEXNOW_KEY_PATH); it proves control of the host by being
 * served from it, not by being secret. Null for a host that is not valid.
 *
 * @param host - The site host, for example `academorix.com`.
 */
export function indexNowKey(host: string): string | null {
  const h = host.trim().toLowerCase();
  if (!/^[a-z0-9.-]+(:\d+)?$/.test(h)) return null;
  return createHash("sha256")
    .update(`academorix-landing-indexnow:v1:${h}`)
    .digest("hex")
    .slice(0, 32);
}

/**
 * The key file's body and headers (`text/plain` with the key), or null for an invalid site URL.
 *
 * @param siteUrl - The site origin of this build (`SITE_URL`).
 */
export function indexNowKeyFile(
  siteUrl: string,
): { body: string; headers: Record<string, string> } | null {
  const host = siteHost(siteUrl);
  const key = host ? indexNowKey(host) : null;
  if (!key) return null;
  return {
    body: key,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  };
}

/**
 * The production-only guard (fails closed). True only when `env` is exactly "prod" and the site
 * is a production host of the landing: dev, staging, preview, an unset or any other value, and a
 * non-production host, all give false.
 *
 * @param env - The deploy environment name (`DEPLOY_TARGET` in the workflow), or undefined.
 * @param siteUrl - The origin that was deployed.
 */
export function indexNowAllowed(env: string | undefined, siteUrl: string): boolean {
  if (env !== INDEXNOW_PROD_ENV) return false;
  const host = siteHost(siteUrl);
  return host !== null && INDEXNOW_PROD_HOSTS.includes(host);
}

/**
 * Whether the post-deploy step may reach the network: the guard above, inside the CI runner
 * (`GITHUB_ACTIONS` is "true"), and not a dry run. An agent's or a developer's run is never one.
 *
 * @param o - The environment name, the site origin, whether this is CI and whether it is a dry run.
 */
export function indexNowMayPost(o: {
  env: string | undefined;
  siteUrl: string;
  ci: boolean;
  dryRun: boolean;
}): boolean {
  return indexNowAllowed(o.env, o.siteUrl) && o.ci && !o.dryRun;
}

/** The text of the XML character references a sitemap writer escapes. */
function unescapeXml(s: string): string {
  return s
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

/**
 * The `<url>` entries of a sitemap (`<loc>` and `<lastmod>`), in document order. A `<url>` without
 * a `<loc>` is skipped; `xhtml:link` alternates inside it are not addresses of their own.
 *
 * @param xml - The sitemap text (`/sitemap.xml`).
 */
export function parseSitemap(xml: string): SitemapEntry[] {
  const entries: SitemapEntry[] = [];
  for (const block of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const inner = block[1] ?? "";
    const loc = /<loc>\s*([^<]*?)\s*<\/loc>/.exec(inner)?.[1];
    if (!loc) continue;
    const mod = /<lastmod>\s*([^<]*?)\s*<\/lastmod>/.exec(inner)?.[1];
    entries.push({ url: unescapeXml(loc), lastModified: mod ? unescapeXml(mod) : null });
  }
  return entries;
}

/**
 * The URLs to submit, from the sitemap diff: every URL in `after` that is not in `before` (added),
 * and every one whose `lastmod` changed. A URL whose `lastmod` is the same, or that has no
 * `lastmod` in `after`, is unchanged; a URL only in `before` (removed) is not submitted.
 *
 * @param before - The previous production sitemap.
 * @param after - The new sitemap.
 */
export function changedUrls(
  before: readonly SitemapEntry[],
  after: readonly SitemapEntry[],
): string[] {
  const previous = new Map(before.map((e) => [e.url, e.lastModified]));
  const changed: string[] = [];
  for (const e of after) {
    if (!previous.has(e.url)) changed.push(e.url);
    else if (e.lastModified !== null && previous.get(e.url) !== e.lastModified) changed.push(e.url);
  }
  return changed;
}

/**
 * The submission for one deploy (pure): the changed URLs of the sitemap diff that are https URLs
 * on the deployed host, deduplicated and capped at INDEXNOW_MAX_URLS. Null when the guard refuses
 * (not production), the site URL is invalid, or no URL changed. The protocol refuses a list that
 * mixes hosts, so a URL on any other host is dropped.
 *
 * @param o - The environment name, the deployed origin, and the sitemaps before and after.
 */
export function indexNowSubmission(o: {
  env: string | undefined;
  siteUrl: string;
  beforeXml: string;
  afterXml: string;
}): IndexNowSubmission | null {
  if (!indexNowAllowed(o.env, o.siteUrl)) return null;
  const host = siteHost(o.siteUrl);
  const key = host ? indexNowKey(host) : null;
  if (!host || !key) return null;
  const urlList: string[] = [];
  const seen = new Set<string>();
  for (const raw of changedUrls(parseSitemap(o.beforeXml), parseSitemap(o.afterXml))) {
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
