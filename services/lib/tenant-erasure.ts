import { fromPublicId, RLS_STATE_SQL, withGlobal } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { info, warn } from "encore.dev/log";

import type { TenantErasureRequestedV1 } from "../platform/tenancy/events";
import { purgeOneTenantRows } from "./seed/tenant-data";

/*
 * A service's part of tenant erasure (docs/policies/tenant-erasure.md) for services whose data
 * is all "operational and personal": hard-delete on `due`; `requested` / `cancelled` change
 * nothing. Services holding financial, safeguarding, medical or audit data keep their own
 * handler (anonymise / seal / retain), never this one.
 *
 * 1. Every tenant-owned table of the service's own database, through `purgeOneTenantRows`:
 *    inside `withTenant` AND with an explicit `tenant_id` predicate (two layers), children
 *    before parents, plus the tenant's `known_tenants` row. `app.erasing` is on for that
 *    transaction only, so an append-only trigger written to allow it
 *    (settings/migrations/2_erasure.up.sql) lets this tenant's DELETE through.
 * 2. Global-by-design tables (no RLS) that still carry a `tenant_id` column (sweep schedules,
 *    inboxes): that tenant's rows only, by explicit predicate.
 *
 * Idempotent: a redelivery deletes zero rows.
 */

interface RlsRow {
  table: string;
  enabled: boolean;
  has_tenant_id: boolean;
}

const IDENT = /^[a-z_][a-z0-9_]*$/;

export interface ErasureResult {
  deleted: number;
  /** Tables that refused (append-only without the erasure exemption). */
  retained: string[];
}

export async function eraseTenantData(
  service: string,
  orm: MikroORM,
  msg: TenantErasureRequestedV1,
): Promise<ErasureResult | null> {
  if (msg.version !== 1) {
    warn("tenant-erasure: unknown version, skipped", { service, version: msg.version });
    return null;
  }
  if (msg.kind !== "due") return null;
  const uuid = fromPublicId("tenant", msg.tenantId);
  const r = await purgeOneTenantRows(orm, msg.tenantId, { restrictedSettings: ["app.erasing"] });

  const state = await orm.em.fork().getConnection().execute<RlsRow[]>(RLS_STATE_SQL);
  const globals = state
    .filter((t) => !t.enabled && t.has_tenant_id && t.table !== "known_tenants")
    .map((t) => t.table);
  if (globals.length > 0) {
    r.deleted += await withGlobal(orm, async (em) => {
      let n = 0;
      for (const t of globals) {
        if (!IDENT.test(t)) throw new Error(`tenant-erasure: unexpected table name "${t}"`);
        const d = await em.execute<{ affectedRows?: number }>(
          `DELETE FROM "${t}" WHERE tenant_id = ?::uuid`,
          [uuid],
          "run",
        );
        n += d.affectedRows ?? 0;
      }
      return n;
    });
  }

  if (r.retained.length > 0) {
    // Give such a table the erasure exemption in a migration (see people's 10_erasure.up.sql).
    warn("tenant-erasure: tables retained", {
      service,
      tenantId: msg.tenantId,
      retained: r.retained.join(","),
    });
  }
  info("tenant-erasure: erased", { service, tenantId: msg.tenantId, deleted: r.deleted });
  return r;
}
