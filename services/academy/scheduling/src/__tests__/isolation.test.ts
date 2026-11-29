import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { authAs, grant, idem } from "../../../../lib/testing";
import { EventRow, RsvpRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { at, oneOff, opsWorld, type OpsWorld } from "./test-world";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("isoa");
});

describe("scheduling isolation", () => {
  let B: OpsWorld;
  let eventA: string;
  beforeAll(async () => {
    B = await opsWorld("schb");
    eventA = await oneOff(w, 21, "17:00");
  });

  it("list: tenant B's board has none of A's sessions", async () => {
    const b = await scheduling.scheduleBoard(
      { from: at(0, "00:00").toISOString(), to: at(30, "00:00").toISOString() },
      { authData: B.owner },
    );
    expect(b.sessions.map((s) => s.eventId)).not.toContain(eventA);
  });

  it("search: A finds its session by title; B gets zero hits for A's term (row 2.69)", async () => {
    const mine = await scheduling.searchSessions({ q: "train", limit: 10 }, { authData: w.owner });
    expect(mine.items.map((h) => h.id)).toContain(eventA);
    expect(mine.items.every((h) => h.kind === "session")).toBe(true);
    const theirs = await scheduling.searchSessions(
      { q: "train", limit: 10 },
      { authData: B.owner },
    );
    expect(theirs.items.map((h) => h.id)).not.toContain(eventA);
    expect(await code(scheduling.searchSessions({ q: "t" }, { authData: w.owner }))).toBe(
      "invalid_argument",
    );
  });

  it("get / update / delete: B on A's session is not_found", async () => {
    expect(await code(scheduling.event({ id: eventA }, { authData: B.owner }))).toBe("not_found");
    expect(
      await code(
        scheduling.moveSession(
          {
            idempotencyKey: idem(),
            eventId: eventA,
            start: at(21, "18:00").toISOString(),
            end: at(21, "19:00").toISOString(),
          },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        scheduling.cancelSession(
          { idempotencyKey: idem(), eventId: eventA, reason: "x" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        scheduling.respondRsvp(
          {
            idempotencyKey: idem(),
            id: eventA,
            athleteId: w.u10.athletes[0]!,
            status: "confirmed",
          },
          { authData: B.guardian },
        ),
      ),
    ).toBe("not_found");
  });

  it("a caller without a grant on the team's node doesn't see its sessions", async () => {
    const other = authAs({ tenantID: w.tenantId, grants: [grant("coach", w.u12.path)] });
    expect(await code(scheduling.event({ id: eventA }, { authData: other }))).toBe("not_found");
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const conn = orm.em.fork().getConnection();
    for (const t of ["events", "rsvps", "teams", "roster_members", "resources", "series"])
      expect((await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n, t).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(EventRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(RsvpRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
