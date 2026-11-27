import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";

import type { DomainPurpose } from "./domains";
import { getOrm } from "./orm";

/*
 * The platform's custom-domain reads for other products (PL-8k, ACA-1026).
 *
 * Lead ruling, 19 Nov 2026 (move-window decision 7): tenancy custom domains stay in the platform
 * (`domains.ts`, `domain-connect.ts`, the health and erasure jobs, `custom_domains` and
 * `custom_domain_index`). A product that serves hosts (the academy website today, the portals
 * later) is a client: it asks here "which academy owns this verified host?" and "which verified
 * hosts does this academy have?", and never reads the domain tables itself. When the move window
 * carves `site-host.ts` into the Sites product, these two functions become its one crossing into
 * tenancy (an internal endpoint), with no table or policy moving with it.
 */

/** A verified custom domain of an academy: `live` once its certificate is issued and it routes. */
export interface VerifiedDomain {
  hostname: string;
  live: boolean;
}

/** The tenant (`ten_…`) of a verified custom domain with this purpose, or null. */
export async function verifiedDomainTenant(
  hostname: string,
  purpose: DomainPurpose,
): Promise<string | null> {
  return withGlobal(await getOrm(), async (em) => {
    // Policy custom_domains_verified_lookup (migration 16): verified rows only, this transaction only.
    await em.execute(`SELECT set_config('app.domain_lookup', 'on', true)`);
    const [r] = await em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM custom_domains
        WHERE hostname = ? AND status = 'verified' AND purpose = ? LIMIT 1`,
      [hostname, purpose],
    );
    return r ? toPublicId("tenant", r.tenant_id) : null;
  });
}

/**
 * An academy's verified custom domains with this purpose, by name. `tenantId` (`ten_…`) comes from
 * the caller's session or a server-side lookup, never from client input.
 */
export async function verifiedDomainsOf(
  tenantId: string,
  purpose: DomainPurpose,
): Promise<VerifiedDomain[]> {
  // Tenant-owned rows: RLS context plus an explicit tenant filter.
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ hostname: string; live: boolean }[]>(
      `SELECT hostname, live_at IS NOT NULL AS live FROM custom_domains
        WHERE tenant_id = ?::uuid AND status = 'verified' AND purpose = ?
        ORDER BY hostname`,
      [fromPublicId("tenant", tenantId), purpose],
    ),
  );
  return rows.map((d) => ({ hostname: d.hostname, live: d.live === true }));
}
