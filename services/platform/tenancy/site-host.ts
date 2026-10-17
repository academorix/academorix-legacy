import { workspaceSlugProblem } from "@academorix/domain";
import { toPublicId, withGlobal } from "@academorix/db";

import { envConfig } from "../../lib/env-config";
import { normaliseHostname } from "./domains";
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

/** Parse a request host (port and trailing dot dropped, lowercased). Exported for tests. */
export function parseSiteHost(raw: string, apex: string): SiteHost | null {
  const host = raw.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  if (apex && host.endsWith(`.${apex}`)) {
    const slug = host.slice(0, -apex.length - 1);
    return !slug.includes(".") && !workspaceSlugProblem(slug) ? { slug } : null;
  }
  const hostname = normaliseHostname(host);
  return hostname ? { hostname } : null;
}

/** The tenant (`ten_…`) of a verified website custom domain, or null. */
export async function websiteDomainTenant(hostname: string): Promise<string | null> {
  return withGlobal(await getOrm(), async (em) => {
    // Policy custom_domains_verified_lookup (migration 10): verified rows only, this transaction only.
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
  const parsed = parseSiteHost(raw, envConfig().sites.apex);
  if (!parsed) return null;
  if ("slug" in parsed) return parsed;
  const tenantId = await websiteDomainTenant(parsed.hostname);
  return tenantId ? { tenantId } : null;
}
