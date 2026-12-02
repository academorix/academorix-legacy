import { fromPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { info } from "encore.dev/log";

import { guard } from "../../../../../../platform/service-kit/errors";
import { getOrm } from "../../../database/orm";

/*
 * Internal (ACA-2633, board OpsAcademies "Last active" column): when anyone in each academy was
 * last active, as a time only (the newest `memberships.last_active_at` of its active members) —
 * never who. The Support Service calls it for the Ops academies list after checking the Operator
 * Flag; it is not exposed. Each academy is read in its own tenant context (RLS), a few at a time,
 * as tenancy's operator directory reads its rows. An academy that can't be read, or a malformed id,
 * is simply absent, so the console shows "—" rather than something false.
 */

/** Academies read at once: well under the pool, so member requests keep a connection. */
const ACTIVITY_CONCURRENCY = 8;
/** The most academies one call answers (the operator directory's own limit). */
export const ACTIVITY_MAX_TENANTS = 500;

export interface TenantActivityWire {
  tenantId: string;
  /** ISO time the academy's most recently active member was last active; null when nobody has been. */
  lastActiveAt: string | null;
}

/** The ids this call reads: well-formed academy ids, each once, at most `ACTIVITY_MAX_TENANTS`. */
export function activityIds(ids: readonly string[]): string[] {
  const out: string[] = [];
  for (const id of new Set(ids)) {
    if (out.length >= ACTIVITY_MAX_TENANTS) break;
    if (tryFromPublicId("tenant", id)) out.push(id);
  }
  return out;
}

export const tenantActivity = api(
  { expose: false, method: "POST", path: "/internal/identity/tenant-activity" },
  async (req: { tenantIds: string[] }): Promise<{ tenants: TenantActivityWire[] }> =>
    guard(async () => {
      const ids = activityIds(req.tenantIds ?? []);
      if (ids.length === 0) return { tenants: [] };
      const orm = await getOrm();
      const one = async (tenantId: string): Promise<TenantActivityWire | null> => {
        try {
          const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
            em.execute<{ at: Date | string | null }[]>(
              `SELECT max(last_active_at) AS "at" FROM memberships
                WHERE tenant_id = ?::uuid AND status = 'active'`,
              [fromPublicId("tenant", tenantId)],
            ),
          );
          const at = rows[0]?.at ?? null;
          return { tenantId, lastActiveAt: at === null ? null : new Date(at).toISOString() };
        } catch (e) {
          info("identity: academy activity unavailable", {
            tenant: tenantId,
            error: e instanceof Error ? e.message : String(e),
          });
          return null;
        }
      };
      const tenants: TenantActivityWire[] = [];
      for (let i = 0; i < ids.length; i += ACTIVITY_CONCURRENCY)
        for (const r of await Promise.all(ids.slice(i, i + ACTIVITY_CONCURRENCY).map(one)))
          if (r) tenants.push(r);
      return { tenants };
    }),
);
