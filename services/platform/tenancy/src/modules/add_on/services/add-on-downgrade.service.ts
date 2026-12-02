import type { AcademyPlanId } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";

import { addOnEndsOnPlanChange, type AddOnEnd } from "../functions/add-on-downgrade-rule.function";
import { endAddOn, runningAddOns } from "../../add/actions/add-ons.action";
import { getOrm } from "../../../database/orm";
import { planAppTable } from "../../tenancy/actions/plan-app-table.action";
import { kindOnFrom } from "../../tenancy/functions/plan-app-table-rule.function";

/*
 * Apply the downgrade rule (add-on-downgrade-rule.ts) after the academy's plan changed: schedule the
 * end of every held add-on the new plan does not sell, through the store's own `end` (audited
 * `add_on.ended`, idempotent: the same end again writes nothing, a sooner end already set stays).
 * Called by billing after a plan switch and on a subscription webhook naming a plan. Never throws:
 * a failure is logged (ids only) and the next plan event or webhook applies it again.
 */
export async function endAddOnsOffPlan(
  tenantId: string,
  plan: AcademyPlanId,
  periodEnd: Date | null,
  now: Date = new Date(),
): Promise<AddOnEnd[]> {
  try {
    const running = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      runningAddOns(em, tenantId),
    );
    const ends = addOnEndsOnPlanChange({
      plan,
      now,
      periodEnd,
      kindOn: kindOnFrom(await planAppTable(now)),
      held: [...running].map(([id, r]) => ({
        id,
        source: r.source,
        since: new Date(r.since),
        endsAt: r.endsAt ? new Date(r.endsAt) : null,
      })),
    });
    for (const e of ends) await endAddOn({ tenantId, addOn: e.id, at: e.at.toISOString() });
    return ends;
  } catch (err) {
    warn("add-on downgrade not applied", {
      tenantId,
      plan,
      error: err instanceof Error ? err.name : "unknown",
    });
    return [];
  }
}
