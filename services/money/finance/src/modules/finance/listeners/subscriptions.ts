import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";
import { warn } from "encore.dev/log";

import { attendanceSubmitted } from "../../../../../../academy/attendance/src/modules/attendance/events/events.event";
import { authAs } from "#lib/synthetic-auth";
import {
  wearableCostIncurred,
  type WearableCostIncurredV1,
} from "../../../../../../coaching/wearables/src/modules/wearables/events/wearable-events.event";
import { VendorRow } from "../../../database/entities/entities";
import { writeOp, type Caller } from "../actions/op";
import { getOrm } from "../../../database/orm";

/** attendance.attendance-submitted → the register read model (evidence a session was delivered). */
export const _registers = new Subscription(attendanceSubmitted, "finance-registers", {
  handler: async (msg) => {
    await withTenant(await getOrm(), { tenantID: msg.tenantId }, (em) =>
      em.execute(
        `INSERT INTO registers (tenant_id, event_id, state, updated_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, now())
         ON CONFLICT (tenant_id, event_id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`,
        [fromPublicId("event", msg.eventId), msg.state],
      ),
    );
  },
});

/** The platform vendor wearable pass-through costs are owed to (one per academy, per provider). */
export const PROVIDER_VENDORS = { footbar: "Footbar" } as const;
export const WEARABLES_EXPENSE_ACCOUNT = "expense:wearables";

export async function providerVendor(
  em: EntityManager,
  tenantId: string,
  provider: keyof typeof PROVIDER_VENDORS,
): Promise<string> {
  const name = PROVIDER_VENDORS[provider];
  await em.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [`vendor:${tenantId}:${provider}`]);
  const found = await em.findOne(VendorRow, { name, archived: false });
  if (found) return found.id;
  const v = em.create(VendorRow, {
    id: newPublicId("vendor"),
    tenantId: tenantId as never,
    name,
    taxNumber: null,
    defaultCategoryId: null,
    archived: false,
    documentFileIds: [],
  });
  await em.flush();
  return v.id;
}

/**
 * wearables.wearable-cost-incurred → the provider's pass-through cost accrues on the academy's
 * ledger: Dr `expense:wearables`, Cr `payable:<Footbar vendor>` — through finance's staged
 * postings (delivered to commerce.postLedger, idempotent on `wearable_cost:<eptsRequestId>`).
 * The amount stays in the provider's currency (EUR); FX into the reporting currency is a P&L
 * concern, not a rewrite of the posting.
 */
export async function onWearableCost(msg: WearableCostIncurredV1): Promise<void> {
  if (msg.version !== 1) return;
  if (!Number.isSafeInteger(msg.amountMinor) || msg.amountMinor <= 0) {
    warn("wearable-cost-incurred without a positive amount; nothing posted", {
      id: msg.eptsRequestId,
    });
    return;
  }
  // A FIXED user id: the durable idempotency row is per caller, and a redelivery must be the same one.
  const a = authAs({
    tenantID: msg.tenantId,
    userID: toPublicId("user", "00000000-0000-0000-0000-000000000000"),
    name: "Wearables billing",
  }) as Caller;
  await writeOp(
    a,
    {
      op: "wearableCost",
      key: `wearable_cost:${msg.eptsRequestId}`,
      request: { id: msg.eptsRequestId },
    },
    async (tx) => {
      const vendorId = await providerVendor(tx.em, msg.tenantId, msg.provider);
      await tx.post({
        key: `wearable_cost:${msg.eptsRequestId}`,
        kind: "expense_accrued",
        memo: `Footbar EPTS · ${msg.units} unit${msg.units === 1 ? "" : "s"} (${msg.tier})`,
        entries: [
          {
            account: WEARABLES_EXPENSE_ACCOUNT,
            amountMinor: msg.amountMinor,
            currency: msg.currency,
          },
          { account: `payable:${vendorId}`, amountMinor: -msg.amountMinor, currency: msg.currency },
        ],
        costCentre: null,
      });
      return { vendorId };
    },
  );
}

export const _wearableCosts = new Subscription(wearableCostIncurred, "finance-wearable-costs", {
  handler: onWearableCost,
});
