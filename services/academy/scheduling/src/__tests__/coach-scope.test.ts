import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem } from "../../../../lib/testing";
import { at, oneOff, opsWorld, type OpsWorld } from "./test-world";

/*
 * Coach scoping on the session reads (list, detail, board): a coach sees only the sessions of
 * teams they hold a coach / head_coach grant on. A coach who is also a parent holds a
 * tenant-wide guardian grant — it must not widen the staff view; their children's sessions
 * show in the family view (`view=family`) with the family's redactions.
 */
describe("scheduling · coach scoping", () => {
  let w: OpsWorld;
  let u10Session = "";
  let u12Session = "";
  let coachParent: AuthData;
  const range = { from: at(-1, "00:00").toISOString(), to: at(10, "00:00").toISOString() };
  const ids = (r: { items: { event: { id: string } }[] }) => r.items.map((x) => x.event.id).sort();

  beforeAll(async () => {
    w = await opsWorld("coachscope");
    u10Session = await oneOff(w, 3, "17:00");
    u12Session = await oneOff(w, 3, "19:00", {
      teamId: w.u12.id,
      resourceIds: [w.resources.pitch2],
      coachStaffIds: [w.staff.u12],
    });
    const userID = newPublicId("user");
    coachParent = authAs({
      tenantID: w.tenantId,
      userID,
      grants: [grant("coach", w.u10.path), grant("guardian", w.rootPath)],
      name: "Karim Coach-Parent",
    });
    // Their child plays on U12 — a team they don't coach.
    await scheduling.syncPersonLinks(
      { userId: userID, links: [{ relation: "guardian", targetId: w.u12.athletes[0]! }] },
      { authData: w.owner },
    );
  });

  it("a coach lists only their teams' sessions", async () => {
    expect(ids(await scheduling.events(range, { authData: w.coach }))).toEqual([u10Session]);
    expect(ids(await scheduling.events(range, { authData: w.owner }))).toEqual(
      [u10Session, u12Session].sort(),
    );
  });

  it("a coach who is also a parent: staff view = coached teams, family view = children", async () => {
    expect(ids(await scheduling.events(range, { authData: coachParent }))).toEqual([u10Session]);
    const family = await scheduling.events({ ...range, view: "family" }, { authData: coachParent });
    expect(ids(family)).toEqual([u12Session]);
    expect(family.items[0]!.mine.map((m) => m.athleteId)).toEqual([w.u12.athletes[0]]);
    expect(family.items[0]!.conflicts).toBeUndefined();

    // Detail of the child's session is the family view: only their own child's invitation.
    const d = await scheduling.event({ id: u12Session }, { authData: coachParent });
    expect(d.canManage).toBe(false);
    expect(d.rsvps.map((r) => r.athleteId)).toEqual([w.u12.athletes[0]]);
  });

  it("session detail: not_found outside the coach's teams; coaches and team level inside", async () => {
    await expect(scheduling.event({ id: u12Session }, { authData: w.coach })).rejects.toMatchObject(
      { code: "not_found" },
    );
    const d = await scheduling.event({ id: u10Session }, { authData: w.coach });
    expect(d.canManage).toBe(true);
    expect(d.coaches.map((c) => [c.id, c.role])).toEqual([
      [w.staff.head, "head_coach"],
      [w.staff.assistant, "assistant"],
    ]);
    expect(d.coaches[0]!.displayName).toBe("Coach U10 Boys 1");
    expect(typeof d.team.level).toBe("string");
    expect(d.rsvps).toHaveLength(w.u10.athletes.length);
    expect(d.rsvps[0]!.athlete).toMatchObject({ lastName: "Haddad", photoUrl: null });
  });

  it("the board: a coach's sessions, teams, coaches and branches stop at their teams", async () => {
    const board = await scheduling.scheduleBoard(range, { authData: w.coach });
    expect(board.sessions.map((s) => s.eventId)).toEqual([u10Session]);
    expect(board.teams.map((t) => t.id)).toEqual([w.u10.id]);
    expect(board.coaches.map((c) => c.staffId).sort()).toEqual(
      [w.staff.head, w.staff.assistant].sort(),
    );
    expect(board.branches).toEqual([{ scopeId: w.branch.id, name: "Downtown", location: null }]);

    const all = await scheduling.scheduleBoard(range, { authData: w.owner });
    expect(all.sessions.map((s) => s.eventId).sort()).toEqual([u10Session, u12Session].sort());
    expect(all.coaches).toHaveLength(3);

    const parent = await scheduling.scheduleBoard(range, { authData: coachParent });
    expect(parent.sessions.map((s) => s.eventId)).toEqual([u10Session]);
  });

  it("a coach can't chase another team's RSVPs", async () => {
    await expect(
      scheduling.chaseRsvps(
        { idempotencyKey: idem(), id: u12Session },
        {
          authData: coachParent,
        },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
