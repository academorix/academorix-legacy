import { workspaceSlugProblem } from "@academorix/domain";
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";

import { envConfig } from "../../lib/env-config";
import { siteHostPrefix, siteSlugHost } from "../../lib/site-hosts";
import { normaliseHostname } from "./domains";
import { TenantRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Which academy a public website host belongs to (ADR-0021, row 15.22):
 *
 *   <slug>.<sites apex>      the academy with that workspace slug (one label only, ADR-0014 §2)
 *   <slug><join apex>        the same on one DNS label: `<slug>-sites-staging.academorix.com`,
 *                            staging's primary host (ACA-2171); `a.b-sites-staging…` is no site
 *   a verified custom domain with purpose `website`
 *
 * Anything else — our own hosts, pending or console domains, an unknown name — is null, and the
 * caller answers not_found without saying why.
 */

export type SiteHost = { slug: string } | { hostname: string };

/**
 * Parse a request host (port and trailing dot dropped, lowercased). `<slug>.<apex>` is a slug
 * host (`<slug><apex>` for a join apex, lib/site-hosts.ts); so is one under a former apex (an
 * apex the sites used to live under: the academy is still found, and the site redirects to its
 * primary host). The slug is exactly one label and a valid workspace slug; anything else under
 * one of the apexes is no site at all. Exported for tests.
 */
export function parseSiteHost(
  raw: string,
  apex: string,
  formerApexes: readonly string[] = [],
): SiteHost | null {
  const host = raw.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  for (const a of [apex, ...formerApexes]) {
    const slug = siteHostPrefix(host, a);
    if (slug === null) continue;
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

/** The hosts of an academy's website: its slug host and its verified website custom domains. */
export interface SiteHosts {
  /** `<slug>.<sites apex>` (`<slug><join apex>`), or null while no apex is configured. */
  slugHost: string | null;
  /** Verified website domains by name; `live` once its certificate is issued and it routes. */
  domains: { hostname: string; live: boolean }[];
}

/**
 * Every host that serves an academy's website now: `<slug>.<sites apex>` (when the apex is set)
 * and its verified website custom domains. The inverse of `siteHostQuery`; an academy that isn't
 * active has none. `tenantId` (`ten_…`) comes from the caller's session, never from client input.
 */
export async function siteHostsDetail(tenantId: string): Promise<SiteHosts> {
  const orm = await getOrm();
  const tenant = await withGlobal(orm, (em) =>
    em.findOne(TenantRow, { id: tenantId as never, status: "active" }),
  );
  if (!tenant) return { slugHost: null, domains: [] };
  // Tenant-owned rows: RLS context plus an explicit tenant filter.
  const domains = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ hostname: string; live: boolean }[]>(
      `SELECT hostname, live_at IS NOT NULL AS live FROM custom_domains
        WHERE tenant_id = ?::uuid AND status = 'verified' AND purpose = 'website'
        ORDER BY hostname`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
  const apex = envConfig().sites.apex;
  return {
    slugHost: siteSlugHost(tenant.slug, apex),
    domains: domains.map((d) => ({ hostname: d.hostname, live: d.live === true })),
  };
}

/** The host names of `siteHostsDetail` (slug host first), for the publish purge. */
export const siteHostNames = (h: SiteHosts): string[] => [
  ...(h.slugHost ? [h.slugHost] : []),
  ...h.domains.map((d) => d.hostname),
];

export async function siteHostsOf(tenantId: string): Promise<string[]> {
  return siteHostNames(await siteHostsDetail(tenantId));
}

/**
 * The one canonical host of an academy's website (SEO audit C1): its website custom domain once
 * that domain is **live** (the first by name when several are), else the slug host. A domain
 * that is verified but not serving yet is never canonical — the site would point search engines
 * at a page that is not the site (review S2). Without a slug host, the first custom domain is
 * the only host there is. Pure. Null when the academy has no host.
 */
export function primarySiteHost(h: SiteHosts): string | null {
  return h.domains.find((d) => d.live)?.hostname ?? h.slugHost ?? h.domains[0]?.hostname ?? null;
}
