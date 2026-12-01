import {
  addMonthsIso,
  cadenceMonths,
  planChangeTiming,
  prorate,
  upgradeAllowanceUnits,
} from "@academorix/domain";
import { fromPublicId } from "@academorix/db";

import { issueInvoice } from "../../billing/functions/billing.function";
import type { Membership, Plan } from "../../../database/entities/entities";
import type { resolveIssuer } from "../services/issuer.service";
import type { Tx } from "../services/op.service";
import type { loadSettings } from "../../settings/functions/settings.function";
import { grantUnits, priceInEffect } from "../../entitlements/services/units.service";

/*
 * Spec 058 E.38: an upgrade (a dearer plan, or the same price with more sessions) applies now —
 * the plan switches today, the price difference for the rest of the cycle is invoiced, and the
 * extra sessions for the days left are granted as an allowance lot ending with the cycle.
 * Downgrades and cadence changes stay "from the next period" (the scheduled plan change).
 */

/** Sessions per cycle of a plan's version in effect on `on` (0 = no fixed allowance). */
async function cycleUnits(tx: Tx, planId: string | null | undefined, on: string) {
  if (!planId) return { units: 0, version: null };
  const version = await priceInEffect(tx.em, "plan", fromPublicId("plan", planId), on);
  const n = Number(version?.terms.sessionsPerCycle);
  const units =
    version?.terms.allowanceMode === "fixed_cycle" && Number.isInteger(n) && n > 0 ? n : 0;
  return { units, version };
}

/**
 * Apply `plan` to `m` now when it is an upgrade the membership can take mid-cycle. Answers what
 * happened, or null (not an upgrade, or not now — the caller keeps the scheduled change).
 */
export async function upgradeNow(
  tx: Tx,
  m: Membership,
  plan: Plan,
  newPriceMinor: number,
  issuer: Awaited<ReturnType<typeof resolveIssuer>>,
  settings: Awaited<ReturnType<typeof loadSettings>>,
): Promise<{ chargedMinor: number; extraUnits: number } | null> {
  if (m.status !== "active" || plan.cadence !== m.cadence) return null;
  if (tx.today < m.currentPeriodStart || tx.today > m.currentPeriodEnd) return null;
  const from = await cycleUnits(tx, m.planId, tx.today);
  const to = await cycleUnits(tx, plan.id, tx.today);
  const timing = planChangeTiming(
    { priceMinor: m.priceMinor, units: from.units },
    { priceMinor: newPriceMinor, units: to.units },
  );
  if (timing !== "now") return null;
  const start = m.currentPeriodStart;
  const end = m.currentPeriodEnd;
  // Review L1: the prices are per FULL cycle. In a prorated first cycle (a calendar-month plan
  // started on the 13th) the days left are a share of the whole cycle (1st → end), not of the
  // shorter first period — else the upgrade charged the full difference for half a month.
  const months = cadenceMonths(m.cadence);
  const fullStart = m.nextBillOn ? [addMonthsIso(m.nextBillOn, -months), start].sort()[0]! : start;
  const chargedMinor = prorate(Math.max(0, newPriceMinor - m.priceMinor), fullStart, end, tx.today);
  if (chargedMinor > 0)
    await issueInvoice(tx, {
      issuer,
      scopeId: m.scopeId,
      payerUserId: m.payerUserId,
      athleteId: m.athleteId,
      membershipId: m.id,
      orderId: null,
      settings,
      lines: [
        {
          description: `Upgrade to ${plan.name} · ${tx.today} → ${end}`,
          quantity: 1,
          unitMinor: chargedMinor,
          discountMinor: Math.round((chargedMinor * m.siblingDiscountBps) / 10_000),
        },
      ],
    });
  const extraUnits = upgradeAllowanceUnits({
    fromUnits: from.units,
    toUnits: to.units,
    periodStart: fullStart,
    periodEnd: end,
    today: tx.today,
  });
  if (extraUnits > 0 && to.version) {
    const membershipUuid = fromPublicId("membership", m.id);
    await grantUnits(tx, {
      key: `upgrade:${membershipUuid}:${fromPublicId("plan", plan.id)}:${start}`,
      source: "allowance",
      athleteUuid: fromPublicId("athlete", m.athleteId),
      payerUuid: fromPublicId("user", m.payerUserId),
      units: extraUnits,
      validFrom: tx.today,
      expiresOn: end,
      membershipUuid,
      priceVersionId: to.version.id,
      cycle: { start, end },
      eligibility: to.version.eligibility,
    });
  }
  m.planId = plan.id as never;
  m.planName = plan.name;
  m.priceMinor = newPriceMinor;
  m.pendingPlanId = null;
  return { chargedMinor, extraUnits };
}
