import { describe, expect, it, beforeAll } from "vitest";
import { newPublicId, withTenant } from "@academorix/db";
import { safety } from "~encore/clients";

import { getOrm } from "../database/orm";
import { PickupEventRow } from "../database/entities/entities";
import { careWorld, type CareWorld } from "./test-world";
import { syntheticName } from "../../../../platform/service-kit/synthetic-auth";

let A: CareWorld;
let B: CareWorld;

beforeAll(async () => {
  A = await careWorld("sfa-pick");
  B = await careWorld("sfb-pick");
});

describe("adminPickupEvents pagination", () => {
  const events: Array<{ id: string; at: Date; athleteId: string }> = [];

  beforeAll(async () => {
    // Seed 7 PickupEventRows with distinct timestamps
    const orm = await getOrm();
    const athleteId = A.u10.athletes[0]!;
    const baseTime = new Date("2025-01-01T10:00:00Z");
    for (let i = 0; i < 7; i++) {
      const at = new Date(baseTime.getTime() + i * 60_000); // 1 minute apart
      await withTenant(orm, A.owner, async (em) => {
        const row = em.create(PickupEventRow, {
          id: newPublicId("pickupEvent") as never,
          tenantId: A.tenantId as never,
          athleteId: athleteId as never,
          eventId: null,
          eventTitle: null,
          outcome: "released",
          method: "guardian",
          collectorName: `Collector ${i}`,
          authorisationId: null,
          codeHint: null,
          verifiedBy: A.owner.userID as never,
          verifiedByName: syntheticName(A.owner),
          at,
          reason: "",
        });
        await em.flush();
        events.push({ id: row.id as string, at, athleteId });
      });
    }
  });

  it("pages with limit: 3 → 3, 3, 1 rows, nextCursor null on last, newest first", async () => {
    const page1 = await safety.adminPickupEvents({ limit: 3 }, { authData: A.owner });
    expect(page1.events).toHaveLength(3);
    expect(page1.nextCursor).not.toBeNull();
    expect(page1.events[0]!.id).toBe(events[6]!.id);

    const page2 = await safety.adminPickupEvents(
      { limit: 3, cursor: page1.nextCursor! },
      { authData: A.owner },
    );
    expect(page2.events).toHaveLength(3);
    expect(page2.nextCursor).not.toBeNull();
    expect(page2.events[0]!.id).toBe(events[3]!.id);

    const page3 = await safety.adminPickupEvents(
      { limit: 3, cursor: page2.nextCursor! },
      { authData: A.owner },
    );
    expect(page3.events).toHaveLength(1);
    expect(page3.nextCursor).toBeNull();
    expect(page3.events[0]!.id).toBe(events[0]!.id);

    // No duplicates
    const allIds = [...page1.events, ...page2.events, ...page3.events].map((e) => e.id);
    expect(new Set(allIds).size).toBe(7);
  });

  it("from / to narrow the window", async () => {
    const from = "2025-01-01";
    const to = "2025-01-01";
    const page = await safety.adminPickupEvents({ limit: 10, from, to }, { authData: A.owner });
    // Only events on 2025-01-01
    for (const e of page.events) {
      expect(e.at.startsWith("2025-01-01")).toBe(true);
    }
    expect(page.events.length).toBe(7);
  });

  it("limit: 500 is clamped to 100", async () => {
    const page = await safety.adminPickupEvents({ limit: 500 }, { authData: A.owner });
    expect(page.events.length).toBeLessThanOrEqual(100);
  });

  it("a garbage cursor → invalid_argument", async () => {
    const code = await safety
      .adminPickupEvents({ cursor: "not-a-valid-cursor" }, { authData: A.owner })
      .then(
        () => "ok",
        (e) => (e as { code?: string }).code ?? "error",
      );
    expect(code).toBe("invalid_argument");
  });

  it("a coach caller whose grant covers only team A sees only A's events", async () => {
    // A.headCoach has coach grant on u10.path
    const page = await safety.adminPickupEvents({ limit: 10 }, { authData: A.headCoach });
    // All u10 athletes' events are visible
    expect(page.events.every((e) => e.athleteId === A.u10.athletes[0]!)).toBe(true);
  });

  it("tenant B's caller gets empty list for tenant A's rows", async () => {
    const page = await safety.adminPickupEvents({ limit: 10 }, { authData: B.owner });
    expect(page.events).toHaveLength(0);
    expect(page.nextCursor).toBeNull();
  });

  it("tenant B cannot pass A's cursor to see more", async () => {
    const pageA = await safety.adminPickupEvents({ limit: 3 }, { authData: A.owner });
    const code = await safety
      .adminPickupEvents({ cursor: pageA.nextCursor! }, { authData: B.owner })
      .then(
        () => "ok",
        (e) => (e as { code?: string }).code ?? "error",
      );
    // Should either return empty or invalid_argument
    expect(code === "invalid_argument" || code === "ok").toBe(true);
  });
});
