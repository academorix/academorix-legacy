import { beforeAll, describe, expect, it } from "vitest";
import { player_development as development } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import { code, devWorld, type DevWorld } from "./test-world";

/*
 * G-1: an athlete's own login reaches nothing before 13. People refuses a new link below 13, but a
 * login linked while an academy allowed 8 stays in this service's copy of the athlete
 * (`selfUserId`, learned from athlete-updated and never cleared by a later null). Every path that
 * reads the copy checks the copy's own date of birth: the viewer (card, goals), the goal audience
 * and the weekly digest.
 */

let w: DevWorld;
let young: { id: string; login: DevWorld["owner"] };
let older: { id: string; login: DevWorld["owner"] };

const yearsAgo = (n: number) => `${new Date().getUTCFullYear() - n}-01-01`;

beforeAll(async () => {
  w = await devWorld("ownage");
  const link = async (athleteId: string, years: number, name: string) => {
    const login = authAs({
      tenantID: w.tenantId,
      grants: [grant("athlete", w.rootPath)],
      name,
    });
    await development.syncAthlete({
      tenantId: w.tenantId,
      athlete: {
        id: athleteId,
        firstName: name,
        lastName: "Own",
        dateOfBirth: yearsAgo(years),
        selfUserId: login.userID,
      },
    });
    return { id: athleteId, login };
  };
  young = await link(w.u10.athletes[2]!, 11, "Young");
  older = await link(w.u10.athletes[3]!, 13, "Older");
});

const goal = (who: DevWorld["owner"], athleteId: string) =>
  development.createGoal(
    {
      idempotencyKey: idem(),
      athleteId,
      type: "milestone",
      title: "Learn a new move",
      target: {
        attribute: null,
        metricKey: null,
        unit: null,
        direction: "higher",
        commitment: null,
        baseline: null,
        target: null,
      },
    } as never,
    { authData: who },
  );

describe("own login under 13 (development)", () => {
  it("the card: a stored login under 13 sees nothing, at 13 it sees its own", async () => {
    const view = (x: { id: string; login: DevWorld["owner"] }) =>
      development.playerCardExtras({ athleteId: x.id }, { authData: x.login });
    expect(await code(view(young))).not.toBe("ok");
    expect(await code(view(older))).toBe("ok");
  });

  it("goals: a stored login under 13 cannot propose, at 13 it can", async () => {
    expect(await code(goal(young.login, young.id))).not.toBe("ok");
    expect((await goal(older.login, older.id)).status).toBe("proposed");
  });

  it("a later null from people does not matter, the stored login is still refused", async () => {
    // people sends `selfUserId: null` for an under-13; development keeps the stored value (event
    // order rule), so the read itself must refuse.
    await development.syncAthlete({
      tenantId: w.tenantId,
      athlete: { id: young.id, firstName: "Young", lastName: "Own", dateOfBirth: yearsAgo(11) },
    });
    expect(
      await code(development.playerCardExtras({ athleteId: young.id }, { authData: young.login })),
    ).not.toBe("ok");
  });

  it("the weekly digest counts a shared note for a login of 13, never one under 13", async () => {
    const note = (athleteId: string) =>
      development.addCoachNote(
        {
          idempotencyKey: idem(),
          athleteId,
          teamId: w.u10.id,
          body: "Good effort today.",
          visibility: "family",
        },
        { authData: w.coach },
      );
    await note(young.id);
    await note(older.id);
    const d = await development.digestCountsInternal({
      tenantId: w.tenantId,
      since: new Date(Date.now() - 86_400_000).toISOString(),
      assessEveryDays: 0,
    });
    expect(d.notes.some((n) => n.userId === young.login.userID)).toBe(false);
    expect(d.notes.find((n) => n.userId === older.login.userID)?.count).toBe(1);
  });
});
