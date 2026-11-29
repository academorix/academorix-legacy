import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { at, oneOff, opsWorld, type OpsWorld } from "./test-world";

/*
 * Ported from packages/academorix/api/src/fixtures/client.test.ts (scoping, rsvp, adminEvents kind filter),
 * against the real scheduling handlers.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
let u10Session = "";
let u12Session = "";
let u10Match = "";
let u12Match = "";
const range = () => ({ from: at(-1, "00:00").toISOString(), to: at(14, "00:00").toISOString() });

beforeAll(async () => {
  w = await opsWorld("rsvp");
  u10Session = await oneOff(w, 3, "17:00");
  u12Session = await oneOff(w, 3, "19:00", {
    teamId: w.u12.id,
    resourceIds: [w.resources.pitch2],
    coachStaffIds: [w.staff.u12],
  });
  u10Match = await oneOff(w, 5, "17:00", { kind: "match" });
  u12Match = await oneOff(w, 5, "19:00", {
    kind: "match",
    teamId: w.u12.id,
    resourceIds: [w.resources.pitch2],
    coachStaffIds: [w.staff.u12],
  });
});

describe("scoping", () => {
  it("a parent only sees their children's teams' sessions, with only their child's RSVP", async () => {
    const r = await scheduling.events({ view: "family", ...range() }, { authData: w.guardian });
    const ids = r.items.map((x) => x.event.id);
    expect(ids).toContain(u10Session);
    expect(ids).not.toContain(u12Session);
    expect(r.items.every((x) => x.mine.every((m) => m.athleteId === w.u10.athletes[0]))).toBe(true);
  });

  it("another family's session is not found, not forbidden", async () => {
    expect(await code(scheduling.event({ id: u12Session }, { authData: w.guardian }))).toBe(
      "not_found",
    );
  });
});

describe("rsvp", () => {
  it("confirms, is idempotent on replay, and enforces transitions", async () => {
    const athleteId = w.u10.athletes[0]!;
    const req = { idempotencyKey: idem(), id: u10Session, athleteId, status: "confirmed" };
    const first = await scheduling.respondRsvp(req, { authData: w.guardian });
    expect(first.status).toBe("confirmed");
    expect(await scheduling.respondRsvp(req, { authData: w.guardian })).toEqual(first);
    // Cancelling a confirmed place needs a reason.
    expect(
      await code(
        scheduling.respondRsvp(
          { idempotencyKey: idem(), id: u10Session, athleteId, status: "cancelled" },
          { authData: w.guardian },
        ),
      ),
    ).toBe("invalid_argument");
    const cancelled = await scheduling.respondRsvp(
      { idempotencyKey: idem(), id: u10Session, athleteId, status: "cancelled", note: "Sick" },
      { authData: w.guardian },
    );
    expect(cancelled.status).toBe("cancelled");
  });

  it("cannot answer for someone else's child", async () => {
    expect(
      await code(
        scheduling.respondRsvp(
          {
            idempotencyKey: idem(),
            id: u10Session,
            athleteId: w.u10.athletes[1]!,
            status: "confirmed",
          },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("chasing is throttled to once per 24h", async () => {
    expect(
      await code(
        scheduling.chaseRsvps(
          { idempotencyKey: idem(), id: u10Session },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("ok");
    expect(
      await code(
        scheduling.chaseRsvps(
          { idempotencyKey: idem(), id: u10Session },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("resource_exhausted");
  });
});

describe("kind filter (console › Schedule › Matches)", () => {
  it("returns match sessions only, coach-scoped for a coach", async () => {
    const all = await scheduling.events({ ...range() }, { authData: w.owner });
    const matches = await scheduling.events({ ...range(), kind: "match" }, { authData: w.owner });
    expect(matches.items.map((x) => x.event.id).sort()).toEqual([u10Match, u12Match].sort());
    expect(matches.items.length).toBeLessThan(all.items.length);
    expect(matches.items.every((x) => x.event.kind === "match")).toBe(true);
    const mine = await scheduling.events({ ...range(), kind: "match" }, { authData: w.coach });
    expect(mine.items.map((x) => x.event.id)).toEqual([u10Match]);
  });

  it("a range longer than about three months is refused", async () => {
    expect(
      await code(
        scheduling.events(
          { from: at(-100, "00:00").toISOString(), to: at(0, "00:00").toISOString() },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });
});
