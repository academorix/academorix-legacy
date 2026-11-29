import {
  embedLinkProblem,
  isSiteV2,
  previewableUrl,
  socialService,
  upgradeSite,
  type SiteDocument,
  type SiteDocumentV2,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";

import { httpsHop, type GuardedGetOptions, type Hop } from "../../../../../../lib/guarded-fetch";
import { knownTenants } from "../../campaigns/services/campaigns";
import { getOrm } from "../../../database/orm";
import { purgeSiteCache } from "../services/site-purge";
import { tid } from "../../campaigns/services/tenant-sql";

/*
 * "When the post is gone" (sites revamp wave 3j, canvas EditorEmbedBlocks): a social section is a
 * link card to one post. Once a day the server asks each post link of every academy's published
 * and draft website whether the post still answers; the card then says "This post is no longer
 * available on <service>. We kept the title below." and the editor's panel says it too.
 *
 *   - One GET from the server under the same guard as every server-side fetch of a third party's
 *     address (https on 443, public addresses on every hop, redirects re-validated, a timeout, no
 *     cookie, no referrer, a fixed user agent), the same fetcher as the picture copy.
 *   - `gone` only when the service answered "not found" (404) or "gone" (410). A timeout, a
 *     refusal, a login wall (401, 403), a rate limit (429) or any server error changes nothing: a
 *     post is never declared gone on a doubt, and a post that answers again is back at once.
 *   - Stored per academy and post link in `site_post_checks` (public links only, no person). The
 *     live view reads it (`gonePostsOf`) and drops the site's cache when a post's state changes.
 */

const USER_AGENT = "Academorix-Website/1";
/** Post links checked per academy per run (a site holds a handful). */
export const POSTS_PER_RUN = 40;

/** The network, a holder so tests answer for the internet. */
export const postNet: { hop: Hop | undefined } = { hop: undefined };

export type PostAnswer = "ok" | "gone" | "unknown";

/** What a status says of a post (pure): 2xx and 3xx ok, 404 and 410 gone, anything else unknown. */
export const postAnswerOf = (status: number): PostAnswer =>
  status === 404 || status === 410 ? "gone" : status >= 200 && status < 400 ? "ok" : "unknown";

/**
 * Ask the service about one post link: follows up to three redirects by hand, each re-validated by
 * `previewableUrl`; a refused address or a failure is `unknown`. Exported for tests.
 */
export async function askPost(
  url: string,
  hop: Hop = postNet.hop ?? httpsHop,
): Promise<PostAnswer> {
  const o: GuardedGetOptions = {
    accept: "text/html,application/xhtml+xml",
    maxBytes: 1024 * 1024,
    userAgent: USER_AGENT,
    timeoutMs: 5_000,
  };
  try {
    let at = previewableUrl(url);
    for (let n = 0; at && n <= 3; n++) {
      const r = await hop(at, o);
      if (r.status >= 300 && r.status < 400 && r.location) {
        at = previewableUrl(new URL(r.location, at).toString());
        continue;
      }
      return postAnswerOf(r.status);
    }
    return "unknown";
  } catch {
    return "unknown";
  }
}

/** The post links of a document's social sections, hidden pages and sections included or not (pure). */
export function postLinksOf(
  doc: SiteDocument | SiteDocumentV2 | null | undefined,
  opts: { shown?: boolean } = {},
): string[] {
  if (!doc) return [];
  const v2 = isSiteV2(doc) ? doc : upgradeSite(doc);
  const out = new Set<string>();
  for (const p of v2.pages ?? []) {
    if (opts.shown && p.hidden) continue;
    for (const s of p.sections ?? []) {
      if (s.kind !== "social" || (opts.shown && s.hidden)) continue;
      const url = typeof s.url === "string" ? s.url.trim() : "";
      if (url && !embedLinkProblem("social", url) && socialService(url)) out.add(url);
    }
  }
  return [...out];
}

const pgArray = (xs: readonly string[]): string =>
  `{${xs.map((x) => `"${x.replace(/(["\\])/g, "\\$1")}"`).join(",")}}`;

/**
 * The post links of `doc` whose post is gone, as the last check recorded. Fails open on a read
 * error (nothing is flagged on a doubt).
 */
export async function gonePostsOf(
  tenantId: string,
  doc: SiteDocument | SiteDocumentV2 | null | undefined,
): Promise<ReadonlySet<string>> {
  const links = postLinksOf(doc);
  if (!links.length) return new Set();
  try {
    const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.execute<{ url: string }[]>(
        `SELECT url FROM site_post_checks
          WHERE tenant_id = ?::uuid AND state = 'gone' AND url = ANY(?::text[])`,
        [tid(em), pgArray(links)],
      ),
    );
    return new Set(rows.map((r) => r.url));
  } catch (e) {
    warn("site posts: state unreadable", { error: e instanceof Error ? e.message : "unknown" });
    return new Set();
  }
}

/**
 * One academy's pass: ask about each post link of its published and draft documents, record the
 * answers, and drop the site's cache when a post's state changed. Returns how many posts changed.
 */
export async function checkSitePosts(
  tenantId: string,
  hop?: Hop,
  now: Date = new Date(),
): Promise<number> {
  const orm = await getOrm();
  const docs = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<
      {
        draft: SiteDocument | SiteDocumentV2 | null;
        published: SiteDocument | SiteDocumentV2 | null;
      }[]
    >(`SELECT draft, published FROM site_documents WHERE tenant_id = ?::uuid`, [tid(em)]),
  );
  const links = [
    ...new Set([...postLinksOf(docs[0]?.published), ...postLinksOf(docs[0]?.draft)]),
  ].slice(0, POSTS_PER_RUN);
  if (!links.length) return 0;
  const before = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ url: string; state: string }[]>(
      `SELECT url, state FROM site_post_checks WHERE tenant_id = ?::uuid AND url = ANY(?::text[])`,
      [tid(em), pgArray(links)],
    ),
  );
  const was = new Map(before.map((r) => [r.url, r.state]));
  let changed = 0;
  for (const url of links) {
    const answer = await askPost(url, hop);
    if (answer === "unknown") continue;
    if ((was.get(url) ?? "ok") !== answer) changed++;
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute(
        `INSERT INTO site_post_checks (tenant_id, url, state, checked_at, gone_since)
         VALUES (?::uuid, ?, ?, ?, CASE WHEN ? = 'gone' THEN ?::timestamptz ELSE NULL END)
         ON CONFLICT (tenant_id, url) DO UPDATE SET
           state = EXCLUDED.state, checked_at = EXCLUDED.checked_at,
           gone_since = CASE
             WHEN EXCLUDED.state = 'gone' THEN COALESCE(site_post_checks.gone_since, EXCLUDED.checked_at)
             ELSE NULL END`,
        [tid(em), url, answer, now, answer, now],
      ),
    );
  }
  if (changed) await purgeSiteCache(tenantId);
  return changed;
}

/** Internal: the daily pass over every academy this service knows. */
export const runSitePostCheck = api(
  { expose: false, method: "POST", path: "/internal/marketing/site-posts/check" },
  async (): Promise<{ tenants: number; changed: number }> => {
    const out = { tenants: 0, changed: 0 };
    for (const tenantId of await knownTenants())
      try {
        out.changed += await checkSitePosts(tenantId);
        out.tenants++;
      } catch (e) {
        error("site posts: check failed for an academy", {
          tenant: tenantId,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return out;
  },
);

export const _sitePostCheck = new CronJob("marketing-site-post-check", {
  title: "Website: mark social post cards whose post is gone",
  schedule: "30 3 * * *",
  endpoint: runSitePostCheck,
});
