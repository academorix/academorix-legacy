import { WORKSPACE_SLUG_MIN, workspaceSlugProblem } from "@academorix/domain";
import { withGlobal } from "@academorix/db";

import { envConfig } from "#lib/env-config";
import { siteHostPrefix, siteSlugHost } from "#lib/site-hosts";
import {
  verifiedDomainsOf,
  verifiedDomainTenant,
} from "../../domain/services/domain-lookup.service";
import { normaliseHostname } from "../../tenancy/actions/domains.action";
import { TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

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
 *
 * Custom domains stay a platform mechanism (lead, 19 Nov, PL-8k / ACA-1026): this file reads them
 * only through `domain-lookup.ts`, never the domain tables, so the Sites carve takes it as a client.
 */

export type SiteHost = { slug: string } | { hostname: string };

/**
 * Whether a host label may be an academy's slug. Sign-up asks for at least `WORKSPACE_SLUG_MIN`
 * letters, but an academy made before that rule keeps its host (the demo academy Ace has three):
 * a short label is read as a slug too, and the lookup finds a tenant only if one has it. Reserved
 * words ("api", "www" …) and anything malformed are still refused.
 */
function isSlugLabel(slug: string): boolean {
  const problem = workspaceSlugProblem(slug);
  if (problem === null) return true;
  return (
    problem === "invalid" &&
    slug.length >= 3 &&
    slug.length < WORKSPACE_SLUG_MIN &&
    /^[a-z][a-z0-9]*$/.test(slug)
  );
}

/**
 * Parse a request host (port and trailing dot dropped, lowercased). `<slug>.<apex>` is a slug
 * host (`<slug><apex>` for a join apex, platform/service-kit/site-hosts.ts); so is one under a former apex (an
 * apex the sites used to live under: the academy is still found, and the site redirects to its
 * primary host). The slug is exactly one label and a valid workspace slug; anything else under
 * one of the apexes is no site at all. Exported for tests.
 */
export function parseSiteHost(
  raw: string,
  apex: string,
  formerApexes: readonly string[] = [],
  localApex = "",
): SiteHost | null {
  const host = raw.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  // A developer's machine: `<slug>.localhost` is a slug host too (env-config `sites.localApex`).
  for (const a of [apex, ...formerApexes, ...(localApex ? [localApex] : [])]) {
    const slug = siteHostPrefix(host, a);
    if (slug === null) continue;
    return !slug.includes(".") && isSlugLabel(slug) ? { slug } : null;
  }
  const hostname = normaliseHostname(host);
  return hostname ? { hostname } : null;
}

/** The tenant (`ten_…`) of a verified website custom domain, or null. */
export async function websiteDomainTenant(hostname: string): Promise<string | null> {
  return verifiedDomainTenant(hostname, "website");
}

/** `{ slug }` or `{ tenantId }` for `academyProfile`, or null when the host is no academy site. */
export async function siteHostQuery(
  raw: string,
): Promise<{ slug: string } | { tenantId: string } | null> {
  const { apex, formerApexes, localApex } = envConfig().sites;
  const parsed = parseSiteHost(raw, apex, formerApexes, localApex);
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
  const tenant = await withGlobal(await getOrm(), (em) =>
    em.findOne(TenantRow, { id: tenantId as never, status: "active" }),
  );
  if (!tenant) return { slugHost: null, domains: [] };
  const apex = envConfig().sites.apex;
  return {
    slugHost: siteSlugHost(tenant.slug, apex),
    domains: await verifiedDomainsOf(tenantId, "website"),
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
