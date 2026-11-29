import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import { authAs, grant, idem } from "../../../../lib/testing";
import { careWorld, code, type CareWorld } from "./test-world";

/*
 * G-1: an athlete's own login reaches nothing before 13. A login stored here while an academy
 * allowed 8 (`athlete_refs.athleteUserId`, learned from athlete-updated; a later null never clears
 * it) is no self for the session tracker, incidents, raise-concern, the AI access log, the account
 * export or a messaging contact, until the athlete's own date of birth says 13.
 */

let w: CareWorld;
let young: { id: string; login: CareWorld["owner"] };
let older: { id: string; login: CareWorld["owner"] };

const born = (years: number) => `${new Date().getUTCFullYear() - years}-01-01`;

beforeAll(async () => {
  w = await careWorld("ownage");
  const link = async (athleteId: string, years: number, name: string) => {
    const login = authAs({
      tenantID: w.tenantId,
      grants: [grant("athlete", w.rootPath)],
      name,
    });
    await safety.syncAthlete(
      {
        athleteId,
        scopePath: w.u10.path,
        firstName: name,
        lastName: "Own",
        dateOfBirth: born(years),
        athleteUserId: login.userID,
        guardians: [],
        teams: [{ teamId: w.u10.id, teamName: "U10 Boys", teamPath: w.u10.path }],
      },
      { authData: w.owner },
    );
    return { id: athleteId, login };
  };
  young = await link(w.u10.athletes[2]!, 11, "Young");
  older = await link(w.u10.athletes[3]!, 13, "Older");
});

describe("own login under 13 (safety)", () => {
  it("relations: no self athlete under 13, the athlete's own at 13", async () => {
    expect((await safety.relations({ authData: young.login })).selfAthleteId).toBeNull();
    expect((await safety.relations({ authData: older.login })).selfAthleteId).toBe(older.id);
  });

  it("the session tracker answers a login of 13 and not_found under 13", async () => {
    expect(
      await code(safety.sessionTracker({ athleteId: young.id }, { authData: young.login })),
    ).toBe("not_found");
    expect(
      await code(safety.sessionTracker({ athleteId: older.id }, { authData: older.login })),
    ).toBe("ok");
  });

  it("incidents: a stored login under 13 sees none of its own, one of 13 sees its own", async () => {
    const report = (athleteId: string) =>
      safety.reportIncident(
        {
          idempotencyKey: idem(),
          athleteId,
          eventId: null,
          kind: "injury",
          occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
          location: "Pitch 1",
          bodyPart: "Knee",
          description: "Knocked knee in warm-up.",
          firstAidGiven: "Ice pack",
          suspectedConcussion: false,
          outcome: "Back to training",
        },
        { authData: w.headCoach },
      );
    await report(young.id);
    await report(older.id);
    const ids = async (who: CareWorld["owner"]) =>
      (await safety.incidents({}, { authData: who })).incidents.map((i) => i.athleteId);
    expect(await ids(young.login)).toEqual([]);
    expect(await ids(older.login)).toEqual([older.id]);
  });

  it("raise-concern: not_found under 13 for the athlete's own login", async () => {
    const raise = (x: { id: string; login: CareWorld["owner"] }) =>
      safety.raiseConcern(
        {
          idempotencyKey: idem(),
          athleteId: x.id,
          category: "welfare",
          severity: "medium",
          summary: "Something is worrying me at home.",
        },
        { authData: x.login },
      );
    expect(await code(raise(young))).toBe("not_found");
    expect(await code(raise(older))).toBe("ok");
  });

  it("the care context and the account export: no own login under 13", async () => {
    const o = { authData: w.owner };
    const ctx = await safety.careContext({ athleteIds: [young.id, older.id] }, o);
    const by = (id: string) => ctx.athletes.find((x) => x.id === id)!;
    expect(by(young.id).athleteUserId).toBeNull();
    expect(by(older.id).athleteUserId).toBe(older.login.userID);
    const own = async (userId: string) =>
      (await safety.careContext({ guardedBy: userId }, o)).athletes.map((x) => x.id);
    expect(await own(young.login.userID)).toEqual([]);
    expect(await own(older.login.userID)).toEqual([older.id]);
  });

  it("a later null from people leaves the stored login, and it is still no self", async () => {
    await safety.syncAthlete(
      {
        athleteId: young.id,
        scopePath: w.u10.path,
        firstName: "Young",
        lastName: "Own",
        dateOfBirth: born(11),
        guardians: [],
        teams: [{ teamId: w.u10.id, teamName: "U10 Boys", teamPath: w.u10.path }],
      },
      { authData: w.owner },
    );
    expect((await safety.relations({ authData: young.login })).selfAthleteId).toBeNull();
  });
});
