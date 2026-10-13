import { beforeAll, describe, expect, it } from "vitest";
import { frontdesk } from "~encore/clients";

import { idem } from "../../lib/testing";
import { laterToday, oneOff, opsWorld, type OpsWorld } from "../scheduling/test-world";
import { VenueRow, VisitorRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Tenant isolation (service checklist): tenant B gets not_found / nothing for tenant A's
 * sessions, visitors and day-pass venues on list / get / write, and RLS is fail-closed.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let A: OpsWorld;
let B: OpsWorld;
let sessionA = "";
let visitorA = "";

beforeAll(async () => {
  A = await opsWorld("deskisoa");
  B = await opsWorld("deskisob");
  sessionA = await oneOff(A, 0, laterToday());
  visitorA = (
    await frontdesk.checkInVisitor(
      { idempotencyKey: idem(), name: "Tenant A", purpose: "meeting", hostName: "x", area: "y" },
      { authData: A.frontDesk },
    )
  ).id;
});

describe("front desk isolation", () => {
  it("list: B's board, today and visitor log hold none of A's records", async () => {
    const board = await frontdesk.receptionBoard({}, { authData: B.frontDesk });
    expect(board.sessions.map((s) => s.eventId)).not.toContain(sessionA);
    const log = await frontdesk.visitorLog({}, { authData: B.frontDesk });
    expect([...log.onSite, ...log.today].map((v) => v.id)).not.toContain(visitorA);
    expect((await frontdesk.frontDeskToday({ authData: B.frontDesk })).visitorsOnSite).toBe(0);
  });

  it("get / write: B on A's session or visitor is not_found", async () => {
    expect(
      await code(
        frontdesk.checkOutVisitor(
          { idempotencyKey: idem(), visitorId: visitorA },
          { authData: B.frontDesk },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        frontdesk.assignVisitorEscort(
          { idempotencyKey: idem(), visitorId: visitorA, escortUserId: null },
          { authData: B.frontDesk },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        frontdesk.deskCheckIn(
          {
            idempotencyKey: idem(),
            eventId: sessionA,
            athleteIds: [A.u10.athletes[0]!],
            stage: "arrived",
          },
          { authData: B.frontDesk },
        ),
      ),
    ).toBe("not_found");
  });

  it("tills: B sees none of A's tills and can't review one", async () => {
    const till = await frontdesk.openTill(
      { idempotencyKey: idem(), floatMinor: 1_000 },
      { authData: A.frontDesk },
    );
    const day = await frontdesk.tillDay({}, { authData: B.owner });
    expect(day.sessions.map((s) => s.id)).not.toContain(till.id);
    expect((await frontdesk.tillState({ authData: B.frontDesk })).session).toBeNull();
    expect(
      await code(
        frontdesk.reviewTill(
          { idempotencyKey: idem(), sessionId: till.id, note: "not mine" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of [
      "desk_arrivals",
      "visitors",
      "day_pass_venues",
      "day_passes",
      "desk_invoices",
      "cashier_sessions",
      "till_movements",
    ])
      expect({ t, n: (await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n }).toEqual({
        t,
        n: 0,
      });
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const em = (await getOrm()).em.fork();
    await expect(em.find(VisitorRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(em.find(VenueRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
