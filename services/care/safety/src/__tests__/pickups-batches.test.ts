import { describe, expect, it, beforeAll } from "vitest";
import { encodeCursor, newPublicId, withTenant } from "@academorix/db";
import { safety } from "~encore/clients";

import { getOrm } from "../database/orm";
import { PickupEventRow } from "../database/entities/entities";
import { authAs, grant } from "#lib/testing";
import { careWorld, type CareWorld } from "./test-world";
import { syntheticName } from "../../../../platform/service-kit/synthetic-auth";

let W: CareWorld;
let scoped: ReturnType<typeof authAs>;

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e) => (e as { code?: string }).code ?? "error",
  );

beforeAll(async () => {
  W = await careWorld("sfa-pickb");
  scoped = authAs({
    tenantID: W.tenantId,
    grants: [grant("admin", W.u10.path)],
    name: "Scoped Admin",
  });
  const orm = await getOrm();
  const seed = (athleteId: string, at: Date, i: number) =>
    withTenant(orm, W.owner, async (em) => {
      em.create(PickupEventRow, {
        id: newPublicId("pickupEvent") as never,
        tenantId: W.tenantId as never,
        athleteId: athleteId as never,
        eventId: null,
        eventTitle: null,
        outcome: "released",
        method: "guardian",
        collectorName: `Collector ${i}`,
        authorisationId: null,
        codeHint: null,
        verifiedBy: W.owner.userID as never,
        verifiedByName: syntheticName(W.owner),
        at,
        reason: "",
      });
      await em.flush();
    });
  // Two in-scope (U10) rows, older than 25 out-of-scope (U12) rows.
  for (let i = 0; i < 2; i++)
    await seed(W.u10.athletes[0]!, new Date(Date.UTC(2025, 1, 1, 10, i)), i);
  for (let i = 0; i < 25; i++)
    await seed(W.u12.athletes[0]!, new Date(Date.UTC(2025, 1, 2, 10, i)), i);
});

describe("adminPickupEvents batching", () => {
  it("budget exhausted with nothing found returns a cursor, not null", async () => {
    const page = await safety.adminPickupEvents({ limit: 1 }, { authData: scoped });
    expect(page.events).toHaveLength(0);
    expect(page.nextCursor).not.toBeNull();
  });

  it("following the cursor spans several batches and reaches the in-scope row", async () => {
    let page = await safety.adminPickupEvents({ limit: 1 }, { authData: scoped });
    for (let i = 0; i < 5 && page.events.length === 0 && page.nextCursor; i++)
      page = await safety.adminPickupEvents(
        { limit: 1, cursor: page.nextCursor },
        { authData: scoped },
      );
    expect(page.events).toHaveLength(1);
    expect(page.events[0]!.athleteId).toBe(W.u10.athletes[0]!);
  });

  it("a malformed cursor time is invalid_argument", async () => {
    const cursor = encodeCursor({ k: "not-a-date", id: newPublicId("pickupEvent") });
    expect(await code(safety.adminPickupEvents({ cursor }, { authData: W.owner }))).toBe(
      "invalid_argument",
    );
  });
});
