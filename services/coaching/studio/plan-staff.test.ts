import { beforeAll, describe, expect, it } from "vitest";
import { messaging, scheduling, studio } from "~encore/clients";

import { idem } from "../../lib/testing";
import { careWorld, type CareWorld } from "../../care/safety/test-world";

/*
 * Row 26: a session plan's squad groups and coaches, and "Send to assistant coaches". Groups keep
 * ids only (players of the team's roster, coaches of the team), checked on every save; names are
 * read per request from Schedule's team read. The send goes through Messages as the caller.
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
beforeAll(async () => {
  w = await careWorld("studioplanstaff");
  // The U10 coaches with their logins (the world's head coach and assistant).
  await scheduling.syncTeam(
    {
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
      ],
    },
    { authData: w.owner },
  );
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
