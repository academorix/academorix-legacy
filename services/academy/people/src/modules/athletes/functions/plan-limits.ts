import type { EntityManager } from "@mikro-orm/postgresql";
import { tenancy } from "~encore/clients";

import { assertPlanRoom } from "../../../../../../lib/plan-limits";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { AthleteRow } from "../../../database/entities/entities";

/*
 * The academy plan's athlete limit. During the 15-day trial the Pro allowance (200 athletes) is
 * a hard stop; chosen plans bill extra athletes instead, so they never block. Checked inside the creating transaction, under a
 * per-tenant advisory lock so two concurrent adds can't both take the last place.
 *
 * The plan comes from tenancy for the tenant `em` is bound to (AuthData the server builds
 * from that tenant id — this runs from handlers and from event-driven placements alike).
 */
export async function assertAthleteRoom(
  em: EntityManager,
  tenantId: string,
  adding = 1,
): Promise<void> {
  const { plan, status } = await tenancy.planLimits({
    authData: authAs({ tenantID: tenantId, name: "Plan limits" }),
  });
  if (!plan) return;
  await em.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [`athlete-limit:${tenantId}`]);
  const used = await em.count(
    AthleteRow,
    { status: { $ne: "archived" } },
    { filters: { scope: false } },
  );
  assertPlanRoom(plan, "athletes", used, adding, status);
}
