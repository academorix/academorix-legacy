import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { makeWorld, type World } from "../../../../../../academorix/money/commerce/src/__tests__/test-world";
import { onUnitsExpiring } from "../listeners/subscriptions.listener";

let W: World;
beforeAll(async () => {
  W = await makeWorld("ntu");
});

describe("notifications ← commerce.session-units-expiring (spec 058 E.18)", () => {
  it("tells the payer once per lot and threshold, without naming the child", async () => {
    const grantId = newPublicId("entitlementGrant");
    const msg = (daysLeft: number) => ({
      version: 1 as const,
      dedupeKey: `session-units-expiring:${grantId}:${daysLeft}`,
      tenantId: W.tenantId,
      grantId,
      athleteId: W.athleteId,
      payerUserId: W.family.userID,
      units: 2,
      expiresOn: "2026-11-17",
      daysLeft,
      occurredAt: new Date().toISOString(),
    });
    await onUnitsExpiring(msg(7));
    await onUnitsExpiring(msg(7)); // redelivery
    await onUnitsExpiring(msg(1));
    const mine = (
      await notifications.notifications({ category: "payments" }, { authData: W.family })
    ).items.filter((n) => n.kind === "session_units_expiring");
    expect(mine.map((n) => n.title).sort()).toEqual([
      "2 unused session credits expire in 7 days",
      "2 unused session credits expire tomorrow",
    ]);
    expect(mine[0]!.body).toBe("Book a session by 17 Nov 2026 to use them.");
  });
});
