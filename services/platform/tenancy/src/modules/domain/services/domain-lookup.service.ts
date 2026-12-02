import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";

import type { DomainPurpose } from "../../tenancy/actions/domains.action";
import { getOrm } from "../../../database/orm";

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

// --- an organisation hub on its own domain (org-site-hub-domains.ts) ---------------------------

/**
 * The organisation (`acc_…` uuid) whose hub a verified hub domain serves, or null. Verified rows
 * only (the migration-16 lookup policy), `purpose = 'hub'` filtered here too.
 */
export async function hubAccountByHost(hostname: string): Promise<string | null> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute(`SELECT set_config('app.domain_lookup', 'on', true)`);
    const [r] = await em.execute<{ hub_account_id: string }[]>(
      `SELECT hub_account_id::text AS hub_account_id FROM custom_domains
        WHERE hostname = ? AND status = 'verified' AND purpose = 'hub' LIMIT 1`,
      [hostname],
    );
    return r?.hub_account_id ?? null;
  });
}

/**
 * The hub's main own domain, its canonical host, once it is live; null when none is main and live
 * (then the free address and every other domain serve the hub without forwarding).
 */
export async function liveHubHost(accountUuid: string): Promise<string | null> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute(`SELECT set_config('app.domain_lookup', 'on', true)`);
    const [r] = await em.execute<{ hostname: string }[]>(
      `SELECT hostname FROM custom_domains
        WHERE hub_account_id = ?::uuid AND status = 'verified' AND purpose = 'hub'
          AND live_at IS NOT NULL AND is_main
        ORDER BY hostname LIMIT 1`,
      [accountUuid],
    );
    return r?.hostname ?? null;
  });
}
