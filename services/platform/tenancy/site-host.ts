import { workspaceSlugProblem } from "@academorix/domain";
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";

import { envConfig } from "../../lib/env-config";
import { normaliseHostname } from "./domains";
import { TenantRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Which academy a public website host belongs to (ADR-0021, row 15.22):
 *
 *   <slug>.<sites apex>      the academy with that workspace slug (one label only, ADR-0014 §2)
 *   a verified custom domain with purpose `website`
 *
 * Anything else — our own hosts, pending or console domains, an unknown name — is null, and the
 * caller answers not_found without saying why.
 */

export type SiteHost = { slug: string } | { hostname: string };

/**
 * Parse a request host (port and trailing dot dropped, lowercased). `<slug>.<apex>` is a slug
 * host; so is `<slug>.<former apex>` (an apex the sites used to live under: the academy is still
 * found, and the site redirects to its primary host). Exported for tests.
 */
export function parseSiteHost(
  raw: string,
  apex: string,
  formerApexes: readonly string[] = [],
): SiteHost | null {
  const host = raw.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  for (const a of [apex, ...formerApexes]) {
    if (!a || !host.endsWith(`.${a}`)) continue;
    const slug = host.slice(0, -a.length - 1);
    return !slug.includes(".") && !workspaceSlugProblem(slug) ? { slug } : null;
  }
  const hostname = normaliseHostname(host);
  return hostname ? { hostname } : null;
}

/** The tenant (`ten_…`) of a verified website custom domain, or null. */
export async function websiteDomainTenant(hostname: string): Promise<string | null> {
  return withGlobal(await getOrm(), async (em) => {
    // Policy custom_domains_verified_lookup (migration 16): verified rows only, this transaction only.
    await em.execute(`SELECT set_config('app.domain_lookup', 'on', true)`);
    const [r] = await em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM custom_domains
        WHERE hostname = ? AND status = 'verified' AND purpose = 'website' LIMIT 1`,
      [hostname],
    );
    return r ? toPublicId("tenant", r.tenant_id) : null;
  });
}

/** `{ slug }` or `{ tenantId }` for `academyProfile`, or null when the host is no academy site. */
export async function siteHostQuery(
  raw: string,
): Promise<{ slug: string } | { tenantId: string } | null> {
  const { apex, formerApexes } = envConfig().sites;
  const parsed = parseSiteHost(raw, apex, formerApexes);
  if (!parsed) return null;
  if ("slug" in parsed) return parsed;
  const tenantId = await websiteDomainTenant(parsed.hostname);
  return tenantId ? { tenantId } : null;
}

/**
 * Every host that serves an academy's website now: `<slug>.<sites apex>` (when the apex is set)
 * and its verified website custom domains. The inverse of `siteHostQuery`; an academy that isn't
 * active has none. `tenantId` (`ten_…`) comes from the caller's session, never from client input.
 */
export async function siteHostsOf(tenantId: string): Promise<string[]> {
  const orm = await getOrm();
  const tenant = await withGlobal(orm, (em) =>
    em.findOne(TenantRow, { id: tenantId as never, status: "active" }),
  );
  if (!tenant) return [];
  // Tenant-owned rows: RLS context plus an explicit tenant filter.
  const domains = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ hostname: string }[]>(
      `SELECT hostname FROM custom_domains
        WHERE tenant_id = ?::uuid AND status = 'verified' AND purpose = 'website'
        ORDER BY hostname`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
  const apex = envConfig().sites.apex;
  return [...(apex ? [`${tenant.slug}.${apex}`] : []), ...domains.map((d) => d.hostname)];
}

/**
 * The one canonical host of an academy's website (SEO audit C1): its verified website custom
 * domain when it has one (the first by name when it has several), else the slug host. Search
 * engines are told only this host, so a site served on two hosts is indexed once. Pure; `hosts`
 * is `siteHostsOf`'s answer. Null when the academy has no host.
 */
export function primarySiteHost(hosts: readonly string[], apex: string): string | null {
  const own = hosts.find((h) => !apex || !h.endsWith(`.${apex}`));
  return own ?? hosts[0] ?? null;
}
