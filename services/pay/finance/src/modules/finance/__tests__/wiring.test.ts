import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { makeWorld } from "../../../../../commerce/src/__tests__/test-world";
import { getOrm as commerceOrm } from "../../../../../commerce/src/database/orm";
import { VendorRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { onWearableCost } from "../listeners/subscriptions.listener";

describe("finance ← wearables.wearable-cost-incurred", () => {
  it("accrues the Footbar pass-through cost once on the academy ledger, owed to one platform vendor", async () => {
    const W = await makeWorld("wcost");
    const msg = {
      version: 1 as const,
      dedupeKey: newPublicId("event"),
      tenantId: W.tenantId,
      provider: "footbar" as const,
      kind: "epts" as const,
      eptsRequestId: newPublicId("event"),
      wearableSessionId: "ws_1",
      athleteId: W.athleteId,
      units: 3,
      amountMinor: 450,
      currency: "EUR",
      tier: "starter",
      requestedByUserId: W.owner.userID,
      occurredAt: new Date().toISOString(),
    };
    await onWearableCost(msg);
    await onWearableCost(msg); // redelivery
    await onWearableCost({ ...msg, eptsRequestId: newPublicId("event"), amountMinor: 150 });

    const vendors = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.find(VendorRow, { name: "Footbar" }),
    );
    expect(vendors).toHaveLength(1);
    const entries = await withTenant(await commerceOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute<{ account: string; amount_minor: string; currency: string }[]>(
        `SELECT account, amount_minor::text, currency FROM ledger_entries
          WHERE account IN ('expense:wearables', ?) ORDER BY account`,
        [`payable:${vendors[0]!.id}`],
      ),
    );
    const sum = (acc: string) =>
      entries.filter((e) => e.account === acc).reduce((n, e) => n + Number(e.amount_minor), 0);
    expect(sum("expense:wearables")).toBe(600);
    expect(sum(`payable:${vendors[0]!.id}`)).toBe(-600);
    expect(new Set(entries.map((e) => e.currency))).toEqual(new Set(["EUR"]));
  });
});
