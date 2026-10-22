import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { enrollmentChanged, type EnrollmentChangedV1 } from "../../academy/people/events";
import { scopeChanged } from "../../platform/tenancy/events";
import { PlacementRow } from "./entities";
import { getOrm } from "./orm";
import { rebaseParams, rebaseSql } from "../../lib/ltree";

/*
 * The placements read model: which teams (scope nodes) an athlete is on, and in which sport.
 * Fed by people's `enrollment-changed`; paths follow tenancy's `scope-changed` (moved).
 * Out-of-order redelivery never resurrects an older state (updated_at wins).
 */

export async function applyEnrollment(msg: EnrollmentChangedV1): Promise<void> {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
    const at = new Date(msg.occurredAt);
    const row = await em.findOne(
      PlacementRow,
      { athleteId: msg.athleteId as never, teamId: msg.teamId as never },
      { filters: { scope: false } },
    );
    const values = {
      scopeId: toPublicId("scope", fromPublicId("team", msg.teamId)) as never,
      scopePath: msg.scopePath,
      sportKey: msg.sportKey,
      active: msg.kind === "started",
      updatedAt: at,
    };
    if (row) {
      if (row.updatedAt > at) return;
      Object.assign(row, values);
    } else
      em.create(PlacementRow, {
        athleteId: msg.athleteId as never,
        teamId: msg.teamId as never,
        tenantId: msg.tenantId as never,
        ...values,
      });
    await em.flush();
  });
}

export const _enrollments = new Subscription(enrollmentChanged, "wearables-placements", {
  handler: applyEnrollment,
});

export const _scopeMoves = new Subscription(scopeChanged, "wearables-rewrite-scope-paths", {
  handler: async (msg) => {
    if (msg.kind !== "moved" || !msg.oldPath) return;
    const orm = await getOrm();
    const tenantUuid = fromPublicId("tenant", msg.tenantId);
    await withTenant(orm, { tenantID: msg.tenantId }, (em) =>
      em.execute(
        `UPDATE athlete_placements SET scope_path = ${rebaseSql("scope_path")}
          WHERE tenant_id = ?::uuid AND scope_path <@ ?::ltree`,
        [...rebaseParams(msg.oldPath!, msg.path), tenantUuid, msg.oldPath],
      ),
    );
  },
});
