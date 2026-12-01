import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { authAs, grant, outcomeOf } from "../../../../../../platform/service-kit/testing";
import { getOrm } from "../../../../../messaging/src/database/orm";
import { oneOff, opsWorld, setSessionTimes, type OpsWorld } from "../../../__tests__/test-world";

/*
 * ACA-1837, the two internal reads workforce's staff status uses. `staffSessionWindows` answers, for
 * the people asked about, the scheduled sessions running in a window: the person, the session id, its
 * kind and its times, never a team, a venue, a resource, a roster or a title. `familyCoaches` answers
 * the logins of the coaches of the teams the CALLER's own family is on, from the caller's own person
 * links. Both read the academy of the session only.
 */

const MIN = 60_000;

let w: OpsWorld;
let other: OpsWorld;
/** The users behind the world's staff ids (the head coach is linked by the world itself). */
let assistantUser: string;
let strangerUser: string;
let running = "";
let ended = "";
let cancelled = "";
/** The i-th athlete of a team (a missing one fails the call that uses it). */
const athleteOf = (list: readonly string[], i: number): string => list[i] ?? "";

beforeAll(async () => {
  w = await opsWorld("stread");
  other = await opsWorld("streadx");
  assistantUser = newPublicId("user");
  strangerUser = newPublicId("user");
  await scheduling.syncPersonLinks(
    { userId: assistantUser, links: [{ relation: "staff", targetId: w.staff.assistant }] },
    { authData: w.owner },
  );
  // A session running now, one that ended an hour ago and one that is cancelled (both coached by the same two people).
  running = await oneOff(w, 1, "09:00");
  ended = await oneOff(w, 1, "11:00");
  cancelled = await oneOff(w, 1, "13:00");
  await setSessionTimes(
    w,
    running,
    new Date(Date.now() - 10 * MIN),
    new Date(Date.now() + 50 * MIN),
  );
  await setSessionTimes(
    w,
    ended,
    new Date(Date.now() - 120 * MIN),
    new Date(Date.now() - 60 * MIN),
  );
  await setSessionTimes(
    w,
    cancelled,
    new Date(Date.now() - 10 * MIN),
    new Date(Date.now() + 50 * MIN),
  );
  await withTenant(await getOrm(), w.owner, (em) =>
    em.execute(`UPDATE events SET status = 'cancelled' WHERE id = ?`, [
      fromPublicId("event", cancelled),
    ]),
  );
});

const windowsFor = (as: OpsWorld["owner"], userIds: string[], fromMin = 0, toMin = 1) =>
  scheduling.staffSessionWindows(
    {
      userIds,
      from: new Date(Date.now() + fromMin * MIN).toISOString(),
      to: new Date(Date.now() + toMin * MIN).toISOString(),
    },
    { authData: as },
  );

describe("staffSessionWindows", () => {
  it("answers the running session of each coach: the person, the session, its kind and its times", async () => {
    const r = await windowsFor(w.owner, [w.headCoach.userID, assistantUser, strangerUser]);
    expect(r.windows.map((x) => [x.userId, x.sessionId]).sort()).toEqual(
      [
        [w.headCoach.userID, running],
        [assistantUser, running],
      ].sort(),
    );
    const one = r.windows[0];
    expect(one?.kind).toBe("training");
    expect(Date.parse(one?.startsAt ?? "")).toBeLessThan(Date.now());
    expect(Date.parse(one?.endsAt ?? "")).toBeGreaterThan(Date.now());
    expect(typeof r.timeZone).toBe("string");
    expect(r.timeZone.length).toBeGreaterThan(0);
  });

  it("never carries a team, a venue, a resource, a roster or a title", async () => {
    const r = await windowsFor(w.owner, [w.headCoach.userID]);
    for (const x of r.windows)
      expect(Object.keys(x).sort()).toEqual(["endsAt", "kind", "sessionId", "startsAt", "userId"]);
  });

  it("leaves out a session that ended, one that is cancelled and one outside the window", async () => {
    const r = await windowsFor(w.owner, [w.headCoach.userID, assistantUser]);
    const ids = new Set(r.windows.map((x) => x.sessionId));
    expect(ids.has(ended)).toBe(false);
    expect(ids.has(cancelled)).toBe(false);
    const later = await windowsFor(w.owner, [w.headCoach.userID], 120, 121);
    expect(later.windows).toEqual([]);
    const earlier = await windowsFor(w.owner, [w.headCoach.userID], -90, -80);
    expect(earlier.windows.map((x) => x.sessionId)).toEqual([ended]);
  });

  it("a person with no staff link, and an empty ask, get nothing", async () => {
    expect((await windowsFor(w.owner, [strangerUser])).windows).toEqual([]);
    expect((await windowsFor(w.owner, [])).windows).toEqual([]);
  });

  it("refuses more than 200 people, a window over 48 hours or backwards, and an id that is not a login", async () => {
    const many = Array.from({ length: 201 }, () => newPublicId("user"));
    expect(await outcomeOf(windowsFor(w.owner, many))).toBe(
      "scheduling_ask_for_at_most_200_people",
    );
    expect(await outcomeOf(windowsFor(w.owner, [strangerUser], 0, 49 * 60))).toBe(
      "scheduling_staff_window_invalid",
    );
    expect(await outcomeOf(windowsFor(w.owner, [strangerUser], 5, 5))).toBe(
      "scheduling_staff_window_invalid",
    );
    expect(await outcomeOf(windowsFor(w.owner, ["nonsense"]))).not.toBe("ok");
    expect(
      await outcomeOf(
        scheduling.staffSessionWindows(
          { userIds: [strangerUser], from: "soon", to: "later" },
          { authData: w.owner },
        ),
      ),
    ).not.toBe("ok");
  });

  it("reads the academy of the session only: another academy gets nothing for the same people", async () => {
    const r = await windowsFor(other.owner, [w.headCoach.userID, assistantUser]);
    expect(r.windows).toEqual([]);
    const own = await windowsFor(other.owner, [other.headCoach.userID]);
    expect(own.windows).toEqual([]);
  });

  it("a caller with no academy is refused", async () => {
    const nobody = authAs({ tenantID: null, grants: [] });
    expect(await outcomeOf(windowsFor(nobody, [strangerUser]))).not.toBe("ok");
  });

  it("a family member reading a coach's word is not narrowed to their own teams (the word holds no place)", async () => {
    const r = await windowsFor(w.guardian, [w.headCoach.userID]);
    expect(r.windows.map((x) => x.userId)).toEqual([w.headCoach.userID]);
  });
});

describe("familyCoaches", () => {
  it("answers the logins of the coaches of the teams the caller's children are on", async () => {
    const r = await scheduling.familyCoaches({ authData: w.guardian });
    // The head coach's staff record is linked to a login; the assistant's is not, so nobody else shows.
    expect(r.userIds).toEqual([w.headCoach.userID]);
    expect((await scheduling.familyCoaches({ authData: w.otherGuardian })).userIds).toEqual([
      w.headCoach.userID,
    ]);
  });

  it("a coach login known on the team itself shows too", async () => {
    const team = {
      teamId: w.u10.id,
      name: "U10 Boys",
      sportKey: "football",
      ageGroup: "U10",
      branchScopeId: w.branch.id,
      branchName: "Downtown",
      coachStaffIds: [w.staff.head, w.staff.assistant],
      coaches: [
        {
          staffId: w.staff.head,
          userId: null,
          name: "Head",
          title: "Head coach",
          role: "head_coach",
        },
        {
          staffId: w.staff.assistant,
          userId: w.coach.userID,
          name: "Assist",
          title: "Assistant",
          role: "assistant",
        },
      ],
    };
    await scheduling.syncTeam(team, { authData: w.owner });
    const r = await scheduling.familyCoaches({ authData: w.guardian });
    expect([...r.userIds].sort()).toEqual([w.headCoach.userID, w.coach.userID].sort());
  });

  it("a guardian of a child on another team gets that team's coaches only", async () => {
    const u12Parent = authAs({
      tenantID: w.tenantId,
      grants: [grant("guardian", w.rootPath)],
      name: "Hind Parent",
    });
    await scheduling.syncPersonLinks(
      {
        userId: u12Parent.userID,
        links: [{ relation: "guardian", targetId: athleteOf(w.u12.athletes, 0) }],
      },
      { authData: w.owner },
    );
    // The U12 coach has no linked login yet: nobody.
    expect((await scheduling.familyCoaches({ authData: u12Parent })).userIds).toEqual([]);
    const u12Coach = newPublicId("user");
    await scheduling.syncPersonLinks(
      { userId: u12Coach, links: [{ relation: "staff", targetId: w.staff.u12 }] },
      { authData: w.owner },
    );
    expect((await scheduling.familyCoaches({ authData: u12Parent })).userIds).toEqual([u12Coach]);
    // The U10 family still sees only the U10 coaches.
    expect((await scheduling.familyCoaches({ authData: w.guardian })).userIds).not.toContain(
      u12Coach,
    );
  });

  it("an adult athlete (a 'self' link) sees the coaches of their own team", async () => {
    const adult = authAs({
      tenantID: w.tenantId,
      grants: [grant("athlete", w.rootPath)],
      name: "Adam Adult",
    });
    await scheduling.syncPersonLinks(
      {
        userId: adult.userID,
        links: [{ relation: "self", targetId: athleteOf(w.u10.athletes, 2) }],
      },
      { authData: w.owner },
    );
    expect((await scheduling.familyCoaches({ authData: adult })).userIds).toContain(
      w.headCoach.userID,
    );
  });

  it("someone with no child on any team, and a coach who is no one's parent, get nobody", async () => {
    expect((await scheduling.familyCoaches({ authData: w.frontDesk })).userIds).toEqual([]);
    expect((await scheduling.familyCoaches({ authData: w.headCoach })).userIds).toEqual([]);
  });

  it("an archived team adds nobody", async () => {
    const lonely = authAs({
      tenantID: w.tenantId,
      grants: [grant("guardian", w.rootPath)],
      name: "Lamia Parent",
    });
    await scheduling.syncPersonLinks(
      {
        userId: lonely.userID,
        links: [{ relation: "guardian", targetId: athleteOf(w.u12.athletes, 1) }],
      },
      { authData: w.owner },
    );
    await withTenant(await getOrm(), w.owner, (em) =>
      em.execute(`UPDATE teams SET status = 'archived' WHERE id = ?`, [
        fromPublicId("team", w.u12.id),
      ]),
    );
    expect((await scheduling.familyCoaches({ authData: lonely })).userIds).toEqual([]);
  });

  it("the family is the caller's own: another academy's guardian and a stranger's links add nothing", async () => {
    expect((await scheduling.familyCoaches({ authData: other.guardian })).userIds).not.toContain(
      w.headCoach.userID,
    );
    const crossed = authAs({
      tenantID: other.tenantId,
      userID: w.guardian.userID,
      grants: [grant("guardian", other.rootPath)],
      name: "Sara Parent",
    });
    // The same login in another academy has no link there: nothing, not this academy's coaches.
    expect((await scheduling.familyCoaches({ authData: crossed })).userIds).toEqual([]);
  });

  it("a caller with no academy is refused", async () => {
    const nobody = authAs({ tenantID: null, grants: [] });
    expect(await outcomeOf(scheduling.familyCoaches({ authData: nobody }))).not.toBe("ok");
  });
});
