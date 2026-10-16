import { Subscription } from "encore.dev/pubsub";
import { tenancy } from "~encore/clients";

import {
  tenantErasureHandler,
  type ErasureContext,
  type ErasurePlan,
} from "../../lib/tenant-erasure";
import { tenantErasureRequested } from "../../platform/tenancy/events";
import { getOrm } from "./orm";

/*
 * Tenant erasure (docs/policies/tenant-erasure.md): once an academy's 30-day closing grace
 * period is over, tenancy publishes `due` and safety erases its rows (lib/tenant-erasure.ts) —
 * pickup people and codes, the gate log, timeline, consents, the access log, incidents, staff
 * credentials, roll-calls, the athlete read model (migration 2 lets the erasure delete the
 * append-only ones) — with ONE exception:
 *
 *   Safeguarding cases are SEALED, not deleted. Each keeps the child's name and date of birth
 *   (`sealed_subject`, copied before the read model goes), is closed as of the erasure if it
 *   was still open, loses its extra readers, and is kept until the child turns the academy's
 *   `safeguardingAge` (floor 25) or `safeguardingYearsAfterClose` (floor 7) years after the
 *   case closed — whichever is later (unknown date of birth: counted from the erasure, i.e. as
 *   if the child were born that day). The table's RESTRICTIVE DSL-only policy stays; with the
 *   academy gone no session can satisfy it, so the cases are unreachable until a `purge`
 *   deletes each one at its `sealed_until`.
 */

const SEALED = ["safeguarding_cases"] as const;

async function seal({ em, uuid, retention, erasingAt }: ErasureContext): Promise<number> {
  const r = await em.execute<{ affectedRows?: number }>(
    `UPDATE safeguarding_cases c SET
        sealed_subject = COALESCE(c.sealed_subject, (
          SELECT jsonb_build_object('firstName', a.first_name, 'lastName', a.last_name,
                                    'dateOfBirth', a.date_of_birth)
            FROM athletes a WHERE a.id = c.athlete_id AND a.tenant_id = c.tenant_id)),
        closed_at = COALESCE(c.closed_at, ?::timestamptz),
        restricted_to = '{}',
        reader_names = '{}'::jsonb
      WHERE c.tenant_id = ?::uuid`,
    [erasingAt, uuid],
    "run",
  );
  await em.execute(
    `UPDATE safeguarding_cases c SET sealed_until = GREATEST(
        c.closed_at + make_interval(years => ?),
        COALESCE(NULLIF(c.sealed_subject->>'dateOfBirth', '')::date, ?::date)::timestamptz
          + make_interval(years => ?))
      WHERE c.tenant_id = ?::uuid`,
    [
      retention.safeguardingYearsAfterClose,
      erasingAt.toISOString().slice(0, 10),
      retention.safeguardingAge,
      uuid,
    ],
    "run",
  );
  return r.affectedRows ?? 0;
}

/** The earliest date a sealed case may go (the next `purge`), or null when none is left. */
async function nextSealedDate({ em, uuid }: ErasureContext): Promise<Date | null> {
  const r = await em.execute<{ at: Date | null }[]>(
    `SELECT min(sealed_until) AS at FROM safeguarding_cases WHERE tenant_id = ?::uuid`,
    [uuid],
  );
  return r[0]?.at ? new Date(r[0].at) : null;
}

export const safetyErasurePlan: ErasurePlan = {
  service: "safety",
  getOrm,
  restrictedSettings: ["app.safeguarding"],
  keep: SEALED,
  prepare: seal,
  keptUntil: nextSealedDate,
  purge: async (ctx) => {
    const r = await ctx.em.execute<{ affectedRows?: number }>(
      `DELETE FROM safeguarding_cases WHERE tenant_id = ?::uuid AND sealed_until <= ?`,
      [ctx.uuid, ctx.now],
      "run",
    );
    return { deleted: r.affectedRows ?? 0, keptUntil: await nextSealedDate(ctx) };
  },
};

export const _tenantErasure = new Subscription(tenantErasureRequested, "safety-tenant-erasure", {
  handler: tenantErasureHandler(safetyErasurePlan, {
    clearance: (r) => tenancy.erasureClearance(r),
    report: (r) => tenancy.recordErasureStep(r),
  }),
});
