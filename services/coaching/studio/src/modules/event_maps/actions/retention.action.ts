// Academorix file contract:
// Purpose: Declares the daily retention sweep endpoint and the batched delete of map events older than each academy's window.
// Boundary: what retention.action declares and nothing the rest of the event_maps module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import { getOrm } from "../../../../orm";
import { DEFAULT_EVENT_MAP_RETENTION_MONTHS } from "../event_maps.settings";

/*
 * The daily sweep for shot & event maps (row 12.24): `map_events` are performance data of a
 * minor, kept for the academy's `studio.eventMaps.retentionMonths`; older rows are hard-deleted,
 * voided ones included. Each academy's window comes from its own setting (read in batches of 50
 * through the Settings Service's internal read) and the delete runs inside `withTenant` with an
 * explicit `tenant_id` predicate, so one academy's setting never touches another's rows. Tenant
 * erasure (`erasure.ts`) already removes everything for a closing academy. Logs carry counts and
 * the academy id only — never an athlete, a tag or a position.
 */

const KEY = "studio.eventMaps.retentionMonths";
/** Rows deleted per statement, and statements per academy and run. shortcut: the rest wait a day. */
export const RETENTION_BATCH = 1000;
export const RETENTION_MAX_BATCHES = 50;
const TENANTS_PER_CALL = 50;

export interface EventMapRetentionResult {
  tenants: number;
  deleted: number;
}

/** ten_… → months. Empty when the Settings Service is unreachable: nothing is deleted on a guess. */
async function windowsFor(tenantPublicIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  try {
    const { tenants } = await settings.tenantValues({ tenantIds: tenantPublicIds, keys: [KEY] });
    for (const t of tenants) {
      const v = t.values[KEY];
      out.set(
        t.tenantId,
        typeof v === "number" && Number.isInteger(v) && v >= 1
          ? v
          : DEFAULT_EVENT_MAP_RETENTION_MONTHS,
      );
    }
  } catch {
    warn("event-map retention: settings unreachable, academies skipped until the next run");
  }
  return out;
}

const SWITCH = "studio.eventMaps.purge.enabled";

/** Platform `studio.eventMaps.purge.enabled`; off when settings can't answer. */
async function purgeOn(tenantPublicId: string): Promise<boolean> {
  try {
    const { entries } = await settings.tenantValuesInternal({
      tenantId: tenantPublicId,
      prefix: "studio.",
    });
    return entries.find((e) => e.key === SWITCH)?.value === true;
  } catch {
    return false;
  }
}

export async function runEventMapRetention(
  now: Date = new Date(),
): Promise<EventMapRetentionResult> {
  const orm = await getOrm();
  const tenantIds = await withGlobal(orm, async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    const rows = await em.execute<{ tenant_id: string }[]>(
      "SELECT DISTINCT tenant_id FROM map_events ORDER BY tenant_id",
    );
    return rows.map((r) => r.tenant_id);
  });

  // Off until the owner turns the purge on: nothing is deleted.
  const first = tenantIds[0];
  if (!first || !(await purgeOn(toPublicId("tenant", first)))) {
    info("event-map retention: switched off, nothing deleted");
    return { tenants: 0, deleted: 0 };
  }

  let deleted = 0;
  let tenants = 0;
  for (let i = 0; i < tenantIds.length; i += TENANTS_PER_CALL) {
    const chunk = tenantIds.slice(i, i + TENANTS_PER_CALL);
    const windows = await windowsFor(chunk.map((id) => toPublicId("tenant", id)));
    for (const tenantId of chunk) {
      const publicId = toPublicId("tenant", tenantId);
      const months = windows.get(publicId);
      if (months === undefined) continue;
      const cutoff = new Date(now.getTime());
      cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
      let removed = 0;
      for (let b = 0; b < RETENTION_MAX_BATCHES; b++) {
        const rows = await withTenant(orm, { tenantID: publicId }, (em) =>
          em.execute<{ id: string }[]>(
            `DELETE FROM map_events
              WHERE id IN (SELECT id FROM map_events
                            WHERE tenant_id = ?::uuid AND created_at < ?
                            ORDER BY created_at LIMIT ?)
                AND tenant_id = ?::uuid
              RETURNING id`,
            [tenantId, cutoff.toISOString(), RETENTION_BATCH, tenantId],
          ),
        );
        removed += rows.length;
        if (rows.length < RETENTION_BATCH) break;
      }
      tenants += 1;
      deleted += removed;
      if (removed > 0)
        info("event-map retention: purged", { tenant: publicId, months, deleted: removed });
    }
  }
  info("event-map retention: done", { tenants, deleted });
  return { tenants, deleted };
}

/** Internal: the cron's endpoint. */
export const eventMapRetentionDaily = api(
  { expose: false, method: "POST", path: "/internal/studio/event-map-retention" },
  async (): Promise<EventMapRetentionResult> => runEventMapRetention(),
);
