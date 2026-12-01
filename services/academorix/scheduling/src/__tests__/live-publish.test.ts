import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { people, scheduling } from "~encore/clients";

import { clearStaff } from "../../../../care/safety/src/__tests__/testing";
import { idem } from "#lib/testing";
import { recordChanged, type RecordChangedV1 } from "../../../../platform/live/src/infra/topics";
import { buildTestWorld, letters, type TestWorld } from "../../../people/src/__tests__/testing";
import { at } from "./test-world";

/*
 * Row 15.26: private sessions publish `record-changed` v1 (ids only) so the private-sessions
 * board refreshes live — `private_coach` when availability / rate is saved, `private_booking`
 * on book (create) and cancel (update). No name, note or price in any message.
 */

let W: TestWorld;
const staffId = newPublicId("staff");
let athleteId: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let spy: any;

const sent = (resource: string): RecordChangedV1[] =>
  spy.mock.calls
    .map((c: [RecordChangedV1]) => c[0])
    .filter((m: RecordChangedV1) => m.resource === resource);

beforeAll(async () => {
  W = await buildTestWorld("slp");
  await scheduling.syncTeam(
    {
      teamId: toPublicId("team", fromPublicId("scope", W.teams.u10.scopeId)),
      name: "U10 Boys",
      sportKey: "football",
      ageGroup: "U10",
      branchScopeId: W.branch.id,
      branchName: "Downtown",
      coachStaffIds: [staffId],
      coaches: [
        { staffId, userId: null, name: "Omar Head", title: "Head coach", role: "head_coach" },
      ],
    },
    { authData: W.owner },
  );
  await clearStaff([staffId], { authData: W.owner });
  athleteId = (
    await people.createAthlete(
      {
        idempotencyKey: idem(),
        athlete: {
          firstName: "Tariq",
          lastName: `Nasser${letters()}`,
          dateOfBirth: "2017-03-02",
          gender: "male",
        },
        guardians: [
          {
            firstName: "Mona",
            lastName: "Nasser",
            email: `mona.${letters()}@example.com`,
            phone: "+971 50 111 2222",
            relationship: "mother",
            // ACA-2584 (CTO ruling, FIG-88): staff never record a guardian's consent; none is sent.
            communication: { channels: ["email"], language: "en" },
          },
        ],
        documents: [],
        enrollment: { teamId: W.teams.u10.id, jerseyNumber: null },
        membership: null,
      },
      { authData: W.owner },
    )
  ).athlete.id;
});

beforeEach(() => {
  spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
});

afterEach(() => {
  spy.mockRestore();
});

describe("live-publish: private sessions (row 15.26)", () => {
  it("savePrivateCoach publishes private_coach update; a replay publishes nothing", async () => {
    const input = {
      idempotencyKey: idem(),
      staffId,
      availability: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
        weekday,
        from: "06:00",
        to: "22:00",
      })),
      hourlyRate: { amountMinor: 20_000, currency: "AED" },
    };
    await scheduling.savePrivateCoach(input, { authData: W.owner });
    expect(sent("private_coach")).toEqual([
      expect.objectContaining({
        version: 1,
        tenantId: W.tenantId,
        resource: "private_coach",
        id: staffId,
        op: "update",
      }),
    ]);
    expect(sent("private_coach")[0]!.scopePath.startsWith(W.rootPath)).toBe(true);
    spy.mockClear();
    await scheduling.savePrivateCoach(input, { authData: W.owner });
    expect(sent("private_coach")).toEqual([]);
  });

  it("booking publishes private_booking create; cancelling publishes update", async () => {
    const b = await scheduling.createPrivateBooking(
      {
        idempotencyKey: idem(),
        staffId,
        athleteIds: [athleteId],
        startsAt: at(3, "16:00").toISOString(),
        durationMinutes: 60,
        note: "Finishing drills",
      },
      { authData: W.owner },
    );
    expect(sent("private_booking")).toEqual([
      expect.objectContaining({ tenantId: W.tenantId, id: b.id, op: "create" }),
    ]);

    spy.mockClear();
    await scheduling.cancelPrivateBooking(
      { idempotencyKey: idem(), id: b.id, reason: "Coach unwell" },
      { authData: W.owner },
    );
    expect(sent("private_booking")).toEqual([expect.objectContaining({ id: b.id, op: "update" })]);

    const payload = JSON.stringify(spy.mock.calls);
    expect(payload).not.toContain("Tariq");
    expect(payload).not.toContain("Finishing drills");
    expect(payload).not.toContain("Coach unwell");
  });

  it("a refused booking publishes nothing", async () => {
    await expect(
      scheduling.createPrivateBooking(
        {
          idempotencyKey: idem(),
          staffId,
          athleteIds: [athleteId],
          startsAt: at(3, "03:00").toISOString(), // outside the 06:00–22:00 window
          durationMinutes: 60,
          note: null,
        },
        { authData: W.owner },
      ),
    ).rejects.toThrow();
    expect(sent("private_booking")).toEqual([]);
  });

  it("syncRoster publishes team update at the team path with no names", async () => {
    const teamId = toPublicId("team", fromPublicId("scope", W.teams.u10.scopeId));
    await scheduling.syncRoster(
      { teamId, members: [{ athleteId, firstName: "Tariq", lastName: "Nasser" }] },
      { authData: W.owner },
    );
    expect(sent("team")).toEqual([expect.objectContaining({ id: teamId, op: "update" })]);
    expect(sent("team")[0]!.scopePath.startsWith(W.rootPath)).toBe(true);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Tariq");
  });
});
