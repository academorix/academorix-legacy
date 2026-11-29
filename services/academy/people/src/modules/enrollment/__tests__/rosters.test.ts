import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { authAs, grant } from "../../../../../../lib/testing";
import { buildTestWorld, draft, idem, type TestWorld } from "../../../__tests__/testing";

/*
 * Rosters (rosters.ts): the board per season (a coach: their team only), eligibility from the
 * clearance status word, add / edit / end through the placement rules, the team page roster —
 * and isolation (another academy: not_found / empty).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let W: TestWorld;
let athleteId: string;
let other: string;

beforeAll(async () => {
  W = await buildTestWorld("ros");
  const r = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.owner });
  athleteId = r.athlete.id;
  other = (await people.createAthlete(draft(null) as never, { authData: W.owner })).athlete.id;
});

describe("rosters", () => {
  it("the board shows the team's players with an eligibility word; a coach sees only their team", async () => {
    const board = await people.adminRosters({}, { authData: W.owner });
    const u10 = board.teams.find((t) => t.teamId === W.teams.u10.id)!;
    expect(u10.players.map((p) => p.athleteId)).toContain(athleteId);
    expect(["cleared", "clearance_expired", "clearance_unknown"]).toContain(
      u10.players[0]!.eligibility,
    );
    expect(board.can.manage).toBe(true);
    const coach = await people.adminRosters({}, { authData: W.coach });
    expect(coach.teams.map((t) => t.teamId)).toEqual([W.teams.u10.id]);
  });

  it("add with a number, edit number / role, a taken number is refused, end keeps history", async () => {
    const added = await people.addToRoster(
      { idempotencyKey: idem(), teamId: W.teams.u10.id, athleteId: other, jerseyNumber: 9 },
      { authData: W.owner },
    );
    const entry = added.players.find((p) => p.athleteId === other)!;
    expect(entry.jerseyNumber).toBe(9);
    const first = added.players.find((p) => p.athleteId === athleteId)!;
    expect(
      await code(
        people.updateRosterEntry(
          {
            idempotencyKey: idem(),
            enrollmentId: first.enrollmentId,
            jerseyNumber: 9,
            position: null,
            squadRole: "player",
          },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");
    const edited = await people.updateRosterEntry(
      {
        idempotencyKey: idem(),
        enrollmentId: entry.enrollmentId,
        jerseyNumber: 10,
        position: null,
        squadRole: "captain",
      },
      { authData: W.owner },
    );
    expect(edited.players.find((p) => p.athleteId === other)).toMatchObject({
      jerseyNumber: 10,
      squadRole: "captain",
    });
    expect(
      await code(
        people.updateRosterEntry(
          {
            idempotencyKey: idem(),
            enrollmentId: entry.enrollmentId,
            jerseyNumber: 11,
            position: null,
            squadRole: "player",
          },
          { authData: W.coach },
        ),
      ),
    ).toBe("permission_denied");
    const ended = await people.removeFromRoster(
      { idempotencyKey: idem(), enrollmentId: entry.enrollmentId, reason: "left" },
      { authData: W.owner },
    );
    expect(ended.players.map((p) => p.athleteId)).not.toContain(other);
  });

  it("the team page roster carries the athlete (no medical notes) and the enrollment", async () => {
    const r = await people.teamRosterEntries({ teamId: W.teams.u10.id }, { authData: W.coach });
    const e = r.entries.find((x) => x.athlete.id === athleteId)!;
    expect(e.enrollment.teamId).toBe(W.teams.u10.id);
    expect(e.athlete.medicalNotes).toBeNull();
    expect(
      await code(people.teamRosterEntries({ teamId: W.teams.u12.id }, { authData: W.coach })),
    ).toBe("not_found");
  });

  // Ported from the retired fixture adapter's client tests ("families never see the roster; coaches do").
  it("families never see the team roster", async () => {
    const parent = W.guardianAuth(newPublicId("user"), "Sara Parent");
    expect(
      await code(people.teamRosterEntries({ teamId: W.teams.u10.id }, { authData: parent })),
    ).toBe("not_found");
  });

  it("isolation: another academy's staff see no teams and get not_found on A's", async () => {
    const B = await buildTestWorld("rosb");
    const board = await people.adminRosters({}, { authData: B.owner });
    expect(board.teams.map((t) => t.teamId)).not.toContain(W.teams.u10.id);
    expect(
      await code(people.teamRosterEntries({ teamId: W.teams.u10.id }, { authData: B.owner })),
    ).toBe("not_found");
    const stranger = authAs({ tenantID: B.tenantId, grants: [grant("owner", B.rootPath)] });
    expect(
      await code(
        people.addToRoster(
          { idempotencyKey: idem(), teamId: W.teams.u10.id, athleteId },
          { authData: stranger },
        ),
      ),
    ).toBe("not_found");
  });
});
