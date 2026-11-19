/**
 * Purge target for a website publish (ADR-0021, row 15.22): marketing's `publishSite` posts the
 * academy's hosts here, and each host's cached `sites/resolve` answer (tag `site:<host>`,
 * lib/site.ts) is expired at once, so the next visit shows the published site.
 *
 *   POST /api/revalidate   Authorization: Bearer <SITES_REVALIDATE_TOKEN>   { "hosts": ["…"] }
 *                                                                        or { "words": true }  (the catalogue was published: every host)
 *
 * Public surface on purpose (the API calls it over the internet); every request must carry the
 * shared token — a Worker secret a human sets (`wrangler secret put SITES_REVALIDATE_TOKEN`),
 * the same value as the API's `secret("SitesRevalidateToken")`. Unset ⇒ 503. The body names
 * hosts only; a purge can never change what a host shows, only make it ask the API again.
 */
import { revalidateTag } from "next/cache";
import { type NextRequest, NextResponse } from "next/server";

import { bearerMatches, hostsFrom, siteTag, wantsWords, WORDS_TAG } from "@/lib/revalidate";

const NO_STORE = { "Cache-Control": "no-store" };

const refuse = (message: string, status: number) =>
  NextResponse.json({ message }, { status, headers: NO_STORE });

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
  // `expire: 0`: a publish is shown on the very next visit, not after one more stale render.
  for (const host of hosts) revalidateTag(siteTag(host), { expire: 0 });
  return NextResponse.json({ revalidated: hosts.map(siteTag) }, { headers: NO_STORE });
}
