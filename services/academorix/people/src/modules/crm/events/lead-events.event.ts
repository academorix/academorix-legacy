import { withTenant } from "@academorix/db";

import { LeadRow, TrialBookingRow } from "../../../database/entities/entities";
import { leadChanged } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";

/**
 * `people.lead-changed` v1 after a lead write commits: funnel facts only (no contact details).
 * Redelivery-safe: the dedupe key follows the lead's last update.
 */
export async function publishLeadChanged(tenantId: string, leadId: string): Promise<void> {
  const facts = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const l = await em.findOne(LeadRow, { id: leadId as never }, { filters: { scope: false } });
    if (!l) return null;
    const trials = await em.count(
      TrialBookingRow,
      { leadId: leadId as never },
      { filters: { scope: false } },
    );
    return { l, trials };
  });
  if (!facts) return;
  const { l, trials } = facts;
  const stamp = (l as { updatedAt?: Date }).updatedAt?.getTime() ?? Date.now();
  await leadChanged.publish({
    version: 1,
    dedupeKey: `lead:${l.id}:${l.stage}:${stamp}:${trials}`,
    tenantId,
    leadId: l.id,
    stage: l.stage,
    source: l.source,
    sportKey: l.sportKey ?? null,
    branchScopeId: (l.branchScopeId as string | null) ?? null,
    trialBooked: trials > 0 || ["trial_booked", "trial_done", "offer", "won"].includes(l.stage),
    registered: l.stage === "won",
    lostReason: l.lostReason ?? null,
    createdAt: l.createdAt.toISOString(),
    occurredAt: new Date().toISOString(),
  });
}
