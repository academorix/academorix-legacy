import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { buildTestWorld, draft, type TestWorld } from "./testing";

/*
 * CN-23 (N6-8): the athlete picker is narrowed on the server. It answers an id, the name and the teams of the athletes the caller can
 * already see (the list's own reach), and nothing else: no guardian, phone, e-mail, balance or document alert, and a search by a
 * guardian's name finds nothing.
 */
describe("people · athlete picker", () => {
  let W: TestWorld;
  let onU10 = "";
  let onU12 = "";

  beforeAll(async () => {
    W = await buildTestWorld("picker");
    const a = draft(W.teams.u10.id);
    onU10 = (
      await people.createAthlete(
        { ...a, athlete: { ...a.athlete, firstName: "Pickerone", lastName: "Alpha" } } as never,
        { authData: W.owner },
      )
    ).athlete.id;
    const b = draft(W.teams.u12.id);
    onU12 = (
      await people.createAthlete(
        {
          ...b,
          // 11 on the season's first day: U12 takes 10 to 11, and the draft's 9-year-old is refused there.
          athlete: {
            ...b.athlete,
            firstName: "Pickertwo",
            lastName: "Beta",
            dateOfBirth: "2015-03-02",
          },
        } as never,
        { authData: W.owner },
      )
    ).athlete.id;
  }, 120_000);

  it("gives only the id, the name and the teams, in name order", async () => {
    const r = await people.athletePicker({ q: "picker" }, { authData: W.owner });
    expect(r.athletes.map((x) => x.id)).toEqual([onU10, onU12]);
    expect(r.athletes[0]).toEqual({
      id: onU10,
      firstName: "Pickerone",
      lastName: "Alpha",
      teams: [{ id: W.teams.u10.id, name: expect.any(String) }],
    });
    expect(Object.keys(r.athletes[0]!).sort()).toEqual(["firstName", "id", "lastName", "teams"]);
    expect(r.more).toBe(false);
  });

  it("searches by the athlete's name only, never by a guardian's", async () => {
    const found = await people.athletePicker({ q: "pickertwo" }, { authData: W.owner });
    expect(found.athletes.map((x) => x.id)).toEqual([onU12]);
    const g = draft(W.teams.u10.id).guardians[0]!;
    const guardian = `${g.firstName} ${g.lastName}`;
    const byGuardian = await people.athletePicker({ q: guardian }, { authData: W.owner });
    expect(byGuardian.athletes.some((x) => x.id === onU10)).toBe(false);
  });

  it("a coach is offered only the athletes on their own teams", async () => {
    const mine = await people.athletePicker({ q: "picker" }, { authData: W.coach });
    expect(mine.athletes.map((x) => x.id)).not.toContain(onU12);
  });

  it("the limit is 1 to 50 and `more` says there are more", async () => {
    const one = await people.athletePicker({ q: "picker", limit: 1 }, { authData: W.owner });
    expect([one.athletes.length, one.more]).toEqual([1, true]);
    for (const limit of [0, 51]) {
      const err = await people
        .athletePicker({ limit }, { authData: W.owner })
        .then(() => null)
        .catch((e: { details?: unknown }) => errorCodeOf(e.details));
      expect(err).toBe("people_limit_is_1_50");
    }
  });
});
