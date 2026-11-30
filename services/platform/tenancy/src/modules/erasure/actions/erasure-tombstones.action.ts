import { withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { files } from "~encore/clients";

import { tombstoneAction } from "#lib/erasure-tombstones";
import { guard } from "#lib/errors";
import { TenantRow } from "../../../database/entities/entities";
import { replayErasure } from "./erasure.action";
import { getOrm } from "../../../database/orm";

/*
 * Restored backups respect erasure (Legal v2.2 T09; apps/academorix/docs/src/internal/policies/tenant-erasure.md). Every academy
 * whose erasure starts leaves a tombstone in object storage (files, erasure-tombstones.ts), which a
 * database restore does not roll back. Daily, each tombstone is compared with the academy's row:
 *
 *   the row is live again (a restore from before the erasure)   erasure replayed (`replayErasure`)
 *   erased more than TOMBSTONE_KEEP_DAYS ago                     tombstone removed (no older backup
 *                                                                can remain)
 *   anything else                                                left as it is
 *
 *   POST /internal/tenancy/erasure/tombstone-sweep   the daily cron body (jobs.ts)
 */
export const erasureTombstoneSweep = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/tombstone-sweep" },
  async (): Promise<{ tombstones: number; replayed: number; removed: number }> =>
    guard(async () => {
      const now = new Date();
      const orm = await getOrm();
      const { tombstones } = await files.listErasureTombstones();
      let replayed = 0;
      let removed = 0;
      for (const t of tombstones) {
        const row = await withGlobal(orm, (em) => em.findOne(TenantRow, { id: t.tenantId }));
        const action = tombstoneAction(
          t,
          row ? { status: row.status, erasedAt: row.erasedAt ?? null } : null,
          now,
        );
        if (action === "replay" && (await replayErasure(t, now))) replayed += 1;
        if (
          action === "remove" &&
          (await files.removeErasureTombstone({ tenantId: t.tenantId })).removed
        )
          removed += 1;
      }
      return { tombstones: tombstones.length, replayed, removed };
    }),
);
