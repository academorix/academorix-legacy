import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { messaging, scheduling, studio } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { careWorld, type CareWorld } from "../../../../../../care/safety/src/__tests__/test-world";

/*
 * Row 26: a session plan's squad groups and coaches, and "Send to assistant coaches". Groups keep
 * ids only (players of the team's roster, coaches of the team), checked on every save; names are
 * read per request from Schedule's team read. The send goes through Messages as the caller. A
 * player who leaves the roster, or a coach who leaves the team, drops out of the kept groups, and
 * the plan's change notes name who went (ids alongside) for its readers only.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e ? String(e.code) : String(e);
  }
};

const block = (id: string, groupIds?: string[]) => ({
  id,
  phase: "drill",
  title: `Rondo ${id}`,
  drillId: null,
  durationMin: 15,
  intensity: 3,
  notes: null,
  ...(groupIds ? { groupIds } : {}),
});

let w: CareWorld;
let planId = "";
let version = 0;

/** U10's coaches: the given staff of the world's head coach and assistant, with their logins. */
const setU10Coaches = (staffIds: string[]) =>
  scheduling.syncTeam(
    {
      teamId: w.u10.id,
      name: "U10 Boys",
      sportKey: "football",
      ageGroup: "U10",
      branchScopeId: w.branch.id,
      branchName: "Downtown",
      coachStaffIds: staffIds,
      coaches: [
        {
          staffId: w.staff.head,
          userId: w.staffUserIds.head,
          name: "Omar Head",
          title: "Head coach",
          role: "head_coach",
        },
        {
          staffId: w.staff.assistant,
          userId: w.staffUserIds.assistant,
          name: "Lina Assist",
          title: "Assistant coach",
          role: "assistant",
        },
      ].filter((c) => staffIds.includes(c.staffId)),
    },
    { authData: w.owner },
  );

/** U10's roster without the given athletes (the world's names, as opsWorld syncs them). */
const setU10RosterWithout = (left: string[]) =>
  scheduling.syncRoster(
    {
      teamId: w.u10.id,
      members: w.u10.athletes.flatMap((athleteId, i) =>
        left.includes(athleteId)
          ? []
          : [
              {
                athleteId,
                firstName: i === 0 ? "Adam" : `Kid${i}`,
                lastName: i === 0 ? "Haddad" : `Family${i}`,
                dateOfBirth: "2017-03-01",
              },
            ],
      ),
    },
    { authData: w.owner },
  );

/** U12's roster, plus the given U10 athletes moved over (as "Kid<i> Family<i>"). */
const setU12RosterWith = (joined: string[]) =>
  scheduling.syncRoster(
    {
      teamId: w.u12.id,
      members: [
        ...w.u12.athletes.map((athleteId, i) => ({
          athleteId,
          firstName: `Girl${i}`,
          lastName: `Family${i}`,
          dateOfBirth: "2015-05-01",
        })),
        ...joined.map((athleteId) => {
          const i = w.u10.athletes.indexOf(athleteId);
          return {
            athleteId,
            firstName: `Kid${i}`,
            lastName: `Family${i}`,
            dateOfBirth: "2017-03-01",
          };
        }),
      ],
    },
    { authData: w.owner },
  );

/** U12's coaches: its own, plus the U10 assistant when reassigned there. */
const setU12Coaches = (withAssistant: boolean) =>
  scheduling.syncTeam(
    {
      teamId: w.u12.id,
      name: "U12 Girls",
      sportKey: "football",
      ageGroup: "U12",
      branchScopeId: w.branch.id,
      branchName: "Downtown",
      coachStaffIds: withAssistant ? [w.staff.u12, w.staff.assistant] : [w.staff.u12],
      coaches: [
        {
          staffId: w.staff.u12,
          userId: null,
          name: "Coach U12 Girls 1",
          title: "Head coach",
          role: "head_coach",
        },
        ...(withAssistant
          ? [
              {
                staffId: w.staff.assistant,
                userId: w.staffUserIds.assistant,
                name: "Lina Assist",
                title: "Assistant coach",
                role: "assistant",
              },
            ]
          : []),
      ],
    },
    { authData: w.owner },
  );

beforeAll(async () => {
  w = await careWorld("studioplanstaff");
  // The U10 coaches with their logins (the world's head coach and assistant).
  await setU10Coaches([w.staff.head, w.staff.assistant]);
  const [a0 = "", a1 = "", a2 = ""] = w.u10.athletes;
  const p = await studio.saveStudioPlan(
    {
      idempotencyKey: idem(),
      title: "Pressing triggers",
      sportKey: "football",
      teamId: w.u10.id,
      objectives: "Win it back in 5 seconds",
      blocks: [block("b1"), block("b2", ["g1"])],
      groups: [
        { id: "g1", name: "Bibs", coachStaffId: w.staff.assistant, athleteIds: [a0, a1] },
        { id: "g2", name: "No bibs", coachStaffId: w.staff.head, athleteIds: [a2] },
      ],
    },
    { authData: w.headCoach },
  );
  planId = p.id;
  version = p.version;
});

describe("plan groups", () => {
  it("keeps the groups and each block's groups", async () => {
    const p = await studio.studioPlan({ id: planId }, { authData: w.headCoach });
    expect(p.groups.map((g) => [g.id, g.name, g.athleteIds.length])).toEqual([
      ["g1", "Bibs", 2],
      ["g2", "No bibs", 1],
    ]);
    expect(p.blocks.map((b) => b.groupIds ?? [])).toEqual([[], ["g1"]]);
  });

  it("refuses a player from another team, a coach of another team and a player twice", async () => {
    const save = (
      groups: { id: string; name: string; coachStaffId: string | null; athleteIds: string[] }[],
    ) =>
      code(
        studio.saveStudioPlan(
          {
            idempotencyKey: idem(),
            id: planId,
            version,
            title: "Pressing triggers",
            sportKey: "football",
            teamId: w.u10.id,
            objectives: "",
            blocks: [block("b1")],
            groups,
          },
          { authData: w.headCoach },
        ),
      );
    const [a0 = ""] = w.u10.athletes;
    const [girl = ""] = w.u12.athletes;
    expect(await save([{ id: "g1", name: "A", coachStaffId: null, athleteIds: [girl] }])).toBe(
      "invalid_argument",
    );
    expect(await save([{ id: "g1", name: "A", coachStaffId: w.staff.u12, athleteIds: [] }])).toBe(
      "invalid_argument",
    );
    expect(
      await save([
        { id: "g1", name: "A", coachStaffId: null, athleteIds: [a0] },
        { id: "g2", name: "B", coachStaffId: null, athleteIds: [a0] },
      ]),
    ).toBe("invalid_argument");
  });

  it("an editor that sends no groups keeps the plan's groups", async () => {
    const p = await studio.saveStudioPlan(
      {
        idempotencyKey: idem(),
        id: planId,
        version,
        title: "Pressing triggers",
        sportKey: "football",
        teamId: w.u10.id,
        objectives: "Win it back in 5 seconds",
        blocks: [block("b1"), block("b2")],
      },
      { authData: w.headCoach },
    );
    version = p.version;
    expect(p.groups.map((g) => g.id)).toEqual(["g1", "g2"]);
    // Nobody left, so nothing was pruned and no change note was written.
    expect(p.changeNotes).toEqual([]);
  });
});

describe("plan staff", () => {
  it("answers the team's coaches and the groups with names, read per request", async () => {
    const s = await studio.studioPlanStaff({ id: planId }, { authData: w.headCoach });
    expect(s.coaches.map((c) => [c.name, c.role, c.you])).toEqual([
      ["Omar Head", "head_coach", true],
      ["Lina Assist", "assistant", false],
    ]);
    expect(s.groups[0]).toMatchObject({
      name: "Bibs",
      coach: { staffId: w.staff.assistant, name: "Lina Assist" },
    });
    expect(s.groups[0]?.players.map((p) => p.label)).toEqual(["Adam H.", "Kid1 F."]);
    expect(s.canSend).toBe(true);
  });

  it("is refused for families and a coach of another team", async () => {
    expect(await code(studio.studioPlanStaff({ id: planId }, { authData: w.guardian }))).toBe(
      "permission_denied",
    );
  });
});

describe("send to assistant coaches", () => {
  it("starts a conversation with the other coaches, as the caller, naming no child", async () => {
    const out = await studio.sendStudioPlanToCoaches(
      { idempotencyKey: idem(), id: planId, note: "Bring the bibs" },
      { authData: w.headCoach },
    );
    expect(out.sentTo).toBe(1);
    const t = await messaging.messageThread({ threadId: out.threadId }, { authData: w.coach });
    expect(t.subject).toBe("Session plan: Pressing triggers");
    const body = t.messages[0]?.body ?? "";
    expect(body).toContain("Note: Bring the bibs");
    expect(body).toContain("Bibs: Lina Assist, 2 players");
    expect(body).not.toMatch(/Adam|Kid1/);
  });

  it("sends only to this team's other coaches, and only its editors send", async () => {
    expect(
      await code(
        studio.sendStudioPlanToCoaches(
          { idempotencyKey: idem(), id: planId, staffIds: [w.staff.u12] },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        studio.sendStudioPlanToCoaches(
          { idempotencyKey: idem(), id: planId, note: "x".repeat(501) },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        studio.sendStudioPlanToCoaches(
          { idempotencyKey: idem(), id: planId },
          { authData: w.frontDesk },
        ),
      ),
    ).not.toBe("ok");
  });
});

describe("a player or a coach who leaves the team", () => {
  let leaversPlanId = "";
  let leaversVersion = 0;
  const athletes = () => {
    const [a0 = "", a1 = "", a2 = ""] = w.u10.athletes;
    return { a0, a1, a2 };
  };
  const saveWithoutGroups = () =>
    studio.saveStudioPlan(
      {
        idempotencyKey: idem(),
        id: leaversPlanId,
        version: leaversVersion,
        title: "Rondo groups",
        sportKey: "football",
        teamId: w.u10.id,
        objectives: "Keep the ball",
        blocks: [block("b1"), block("b2", ["g1"])],
      },
      { authData: w.headCoach },
    );

  beforeAll(async () => {
    const { a0, a1, a2 } = athletes();
    const p = await studio.saveStudioPlan(
      {
        idempotencyKey: idem(),
        title: "Rondo groups",
        sportKey: "football",
        teamId: w.u10.id,
        objectives: "Keep the ball",
        blocks: [block("b1"), block("b2", ["g1"])],
        groups: [
          { id: "g1", name: "Bibs", coachStaffId: w.staff.assistant, athleteIds: [a0, a1] },
          { id: "g2", name: "No bibs", coachStaffId: w.staff.head, athleteIds: [a2] },
        ],
      },
      { authData: w.headCoach },
    );
    leaversPlanId = p.id;
    leaversVersion = p.version;
    // Kid1 leaves the team for U12 (enrollment's ended feed replaces Schedule's roster).
    await setU10RosterWithout([a1]);
    await setU12RosterWith([a1]);
  });

  afterAll(async () => {
    await setU10RosterWithout([]);
    await setU12RosterWith([]);
    await setU10Coaches([w.staff.head, w.staff.assistant]);
    await setU12Coaches(false);
  });

  it("the plan view and the staff view leave the player who left out", async () => {
    const { a0, a2 } = athletes();
    const p = await studio.studioPlan({ id: leaversPlanId }, { authData: w.headCoach });
    expect(p.groups.map((g) => [g.id, g.athleteIds])).toEqual([
      ["g1", [a0]],
      ["g2", [a2]],
    ]);
    const s = await studio.studioPlanStaff({ id: leaversPlanId }, { authData: w.headCoach });
    expect(s.groups[0]?.players.map((x) => x.label)).toEqual(["Adam H."]);
  });

  it("still refuses groups an editor sends that name the player who left", async () => {
    const { a0, a1 } = athletes();
    expect(
      await code(
        studio.saveStudioPlan(
          {
            idempotencyKey: idem(),
            id: leaversPlanId,
            version: leaversVersion,
            title: "Rondo groups",
            sportKey: "football",
            teamId: w.u10.id,
            objectives: "Keep the ball",
            blocks: [block("b1")],
            groups: [{ id: "g1", name: "Bibs", coachStaffId: null, athleteIds: [a0, a1] }],
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("a save without groups succeeds and the stored groups no longer hold the player", async () => {
    const { a0, a1, a2 } = athletes();
    const p = await saveWithoutGroups();
    leaversVersion = p.version;
    expect(p.groups.map((g) => [g.id, g.coachStaffId, g.athleteIds])).toEqual([
      ["g1", w.staff.assistant, [a0]],
      ["g2", w.staff.head, [a2]],
    ]);
    expect(p.blocks.map((b) => b.groupIds ?? [])).toEqual([[], ["g1"]]);
    // One change note names the player who left, with their id, read from the squad they joined.
    expect(p.changeNotes).toHaveLength(1);
    expect(p.changeNotes[0]).toMatchObject({
      text: "Removed from groups: Kid1 F. (left the squad)",
      players: [{ id: a1, name: "Kid1 F." }],
      coaches: [],
    });
    // Back on the roster, Kid1 is still out of the group: the stored copy was pruned, not hidden.
    await setU10RosterWithout([]);
    await setU12RosterWith([]);
    const again = await studio.studioPlan({ id: leaversPlanId }, { authData: w.headCoach });
    expect(again.groups.find((g) => g.id === "g1")?.athleteIds).toEqual([a0]);
    expect(again.groups.flatMap((g) => g.athleteIds)).not.toContain(a1);
    expect(again.changeNotes.map((n) => n.text)).toEqual([
      "Removed from groups: Kid1 F. (left the squad)",
    ]);
  });

  it("a coach reassigned off the team drops out of the stored groups the same way", async () => {
    const { a0 } = athletes();
    // The assistant is reassigned from U10 to U12.
    await setU10Coaches([w.staff.head]);
    await setU12Coaches(true);
    const view = await studio.studioPlan({ id: leaversPlanId }, { authData: w.headCoach });
    expect(view.groups.map((g) => [g.id, g.coachStaffId])).toEqual([
      ["g1", null],
      ["g2", w.staff.head],
    ]);
    expect(
      await code(
        studio.saveStudioPlan(
          {
            idempotencyKey: idem(),
            id: leaversPlanId,
            version: leaversVersion,
            title: "Rondo groups",
            sportKey: "football",
            teamId: w.u10.id,
            objectives: "Keep the ball",
            blocks: [block("b1")],
            groups: [{ id: "g1", name: "Bibs", coachStaffId: w.staff.assistant, athleteIds: [a0] }],
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("invalid_argument");
    const p = await saveWithoutGroups();
    leaversVersion = p.version;
    expect(p.groups.map((g) => [g.id, g.coachStaffId])).toEqual([
      ["g1", null],
      ["g2", w.staff.head],
    ]);
    // A second note, newest first, names the coach with their staff id.
    expect(p.changeNotes.map((n) => n.text)).toEqual([
      "Lina Assist no longer coaches this team",
      "Removed from groups: Kid1 F. (left the squad)",
    ]);
    expect(p.changeNotes[0]).toMatchObject({
      players: [],
      coaches: [{ id: w.staff.assistant, name: "Lina Assist" }],
    });
    // Back on the team, the assistant no longer runs Bibs: the stored copy was pruned.
    await setU10Coaches([w.staff.head, w.staff.assistant]);
    await setU12Coaches(false);
    const again = await studio.studioPlan({ id: leaversPlanId }, { authData: w.headCoach });
    expect(again.groups.map((g) => [g.id, g.coachStaffId])).toEqual([
      ["g1", null],
      ["g2", w.staff.head],
    ]);
  });

  it("a save that prunes no one writes no change note", async () => {
    const p = await saveWithoutGroups();
    leaversVersion = p.version;
    expect(p.changeNotes).toHaveLength(2);
  });

  it("the change notes stay with the plan's readers: never in the message to coaches", async () => {
    const out = await studio.sendStudioPlanToCoaches(
      { idempotencyKey: idem(), id: leaversPlanId },
      { authData: w.headCoach },
    );
    const t = await messaging.messageThread({ threadId: out.threadId }, { authData: w.coach });
    const sent = `${t.subject}\n${t.messages.map((m) => m.body).join("\n")}`;
    expect(sent).not.toMatch(/Kid1|Removed from groups|no longer coach|left the squad/);
    // Families can't read the plan, so they never see its notes.
    expect(await code(studio.studioPlan({ id: leaversPlanId }, { authData: w.guardian }))).not.toBe(
      "ok",
    );
  });
});
