import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { makeWorld } from "../commerce/test-world";
import { getOrm as commerceOrm } from "../commerce/orm";
import { VendorRow } from "./entities";
import { getOrm } from "./orm";
import { onAttendanceSubmitted, onWearableCost } from "./subscriptions";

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

describe("finance ← attendance.attendance-submitted", () => {
  it("keeps one register row per session, moving from submitted to confirmed; another academy's register stays apart", async () => {
    const tenantId = newPublicId("tenant");
    const other = newPublicId("tenant");
    const eventId = newPublicId("event");
    const msg = (tenant: string, state: "submitted" | "confirmed") => ({
      version: 1 as const,
      dedupeKey: `${tenant}:${eventId}:${state}`,
      tenantId: tenant,
      eventId,
      teamId: newPublicId("team"),
      scopePath: "acad.north.u10",
      state,
      counts: { present: 8, late: 1, absent: 1, excused: 0 },
      absentAthleteIds: [],
      occurredAt: new Date().toISOString(),
    });
    const registers = async (tenant: string) =>
      withTenant(await getOrm(), { tenantID: tenant }, (em) =>
        em.execute<{ state: string }[]>("SELECT state FROM registers"),
      );
    await onAttendanceSubmitted(msg(tenantId, "submitted"));
    await onAttendanceSubmitted(msg(tenantId, "submitted")); // redelivery
    expect(await registers(tenantId)).toEqual([{ state: "submitted" }]);
    await onAttendanceSubmitted(msg(tenantId, "confirmed"));
    expect(await registers(tenantId)).toEqual([{ state: "confirmed" }]);
    expect(await registers(other)).toEqual([]);
    await onAttendanceSubmitted(msg(other, "submitted"));
    expect(await registers(tenantId)).toEqual([{ state: "confirmed" }]);
    expect(await registers(other)).toEqual([{ state: "submitted" }]);
  });
});
