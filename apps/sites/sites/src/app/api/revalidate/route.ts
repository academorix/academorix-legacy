/**
 * Purge target for a website publish (ADR-0021, row 15.22): marketing's `publishSite` posts the
 * academy's hosts here, and each host's cached `sites/resolve` answer (tag `site:<host>`,
 * src/functions/site.function.ts) is expired at once, so the next visit shows the published site.
 *
 *   POST /api/revalidate   Authorization: Bearer <SITES_REVALIDATE_TOKEN>   { "hosts": ["…"] }
 *                                                                        or { "words": true }  (the catalogue was published: every host)
 *
 * Public surface on purpose (the API calls it over the internet); every request must carry the
 * shared token — a Worker secret a human sets (`wrangler secret put SITES_REVALIDATE_TOKEN`),
 * the same value as the API's `secret("SitesRevalidateToken")`. Unset ⇒ 503. The body names
 * hosts only; a purge can never change what a host shows, only make it ask the API again.
 *
 * After the answer (SEO-T14): each primary host's indexable pages are sent to IndexNow, so Bing
 * and Yandex recrawl the published site at once (src/functions/indexnow.function.ts). Production only, best effort,
 * never slows or fails the purge; nothing is logged (this app never logs).
 */
import { revalidateTag } from "next/cache";
import { after, type NextRequest, NextResponse } from "next/server";

import { indexNowSubmission } from "@/src/functions/indexnow.function";
import {
  bearerMatches,
  hostsFrom,
  siteTag,
  wantsWords,
  WORDS_TAG,
} from "@/src/functions/revalidate.function";
import { sitemapEntries } from "@/src/functions/seo.function";
import { forgetSite, getSite, siteIndexable } from "@/src/functions/site.function";

const NO_STORE = { "Cache-Control": "no-store" };

const refuse = (message: string, status: number) =>
  NextResponse.json({ message }, { status, headers: NO_STORE });

const PING_TIMEOUT_MS = 5_000;

/** Tell IndexNow about the published pages of each academy behind `hosts`, once per site. */
async function pingSearchEngines(hosts: readonly string[], token: string): Promise<void> {
  if (!siteIndexable()) return;
  const done = new Set<string>();
  for (const host of hosts) {
    try {
      const found = await getSite(host);
      if (!found || done.has(found.primaryHost)) continue;
      done.add(found.primaryHost);
      const submission = indexNowSubmission({
        token,
        primaryHost: found.primaryHost,
        urls: sitemapEntries({
          site: found.site,
          primaryHost: found.primaryHost,
          publishedAt: found.publishedAt,
          indexable: true,
        }).map((e) => e.url),
      });
      if (!submission) continue;
      // A refusal changes nothing for the site: the sitemap carries the change regardless.
      await fetch(submission.url, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: submission.body,
        signal: AbortSignal.timeout(PING_TIMEOUT_MS),
      });
    } catch {
      // Best effort: the sitemap still carries the change on the next crawl.
    }
  }
}

export async function POST(req: NextRequest) {
  const token = process.env.SITES_REVALIDATE_TOKEN;
  if (!token) return refuse("Revalidation is not configured.", 503);
  if (!bearerMatches(req.headers.get("authorization"), token)) return refuse("Unauthorized.", 401);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return refuse("Body must be JSON.", 400);
  }
  const hosts = hostsFrom(body);
  if (!hosts) return refuse("hosts must be 1 to 50 host names, or words true.", 400);
  // The platform's word catalogue was published: every site's answer carries its words.
  if (wantsWords(body)) revalidateTag(WORDS_TAG, { expire: 0 });
  // `expire: 0`: a publish is shown on the very next visit, not after one more stale render. The
  // kept outage copy goes too: a visibility change purges its hosts, and a site switched away from
  // live must never be drawn from its old public copy. Here at once (src/functions/site.function.ts `forgetSite`);
  // in every other isolate because the expired tag also renews the host's shared stamp, which no
  // copy kept before it matches (src/constants/outage-copy.constant.ts).
  for (const host of hosts) {
    revalidateTag(siteTag(host), { expire: 0 });
    forgetSite(host);
  }
  after(() => pingSearchEngines(hosts, token));
  return NextResponse.json({ revalidated: hosts.map(siteTag) }, { headers: NO_STORE });
}
