import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { buildTestWorld, draft, type TestWorld } from "../../../__tests__/testing";

/* Command-center entity search: reach follows the athlete list; tenants never mix. */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

let A: TestWorld;
let B: TestWorld;
beforeAll(async () => {
  A = await buildTestWorld("srcha");
  B = await buildTestWorld("srchb");
});

describe("people.search", () => {
  it("finds athletes, their guardians and teams; coaches only see their team's athletes", async () => {
    const mine = await people.createAthlete(
      draft(A.teams.u10.id, {
        athlete: {
          firstName: "Zyrax",
          lastName: "Quillon",
          dateOfBirth: "2017-03-02",
          gender: "male",
        },
      }) as never,
      { authData: A.frontDesk },
    );
    await people.createAthlete(
      draft(A.teams.swim.id, {
        athlete: {
          firstName: "Zyrax",
          lastName: "Other",
          dateOfBirth: "2017-03-02",
          gender: "male",
        },
      }) as never,
      { authData: A.frontDesk },
    );
    const owner = await people.search({ q: "zyrax" }, { authData: A.owner });
    expect(owner.items.filter((i) => i.kind === "athlete")).toHaveLength(2);
    const coach = await people.search({ q: "zyrax" }, { authData: A.coach });
    expect(coach.items.map((i) => i.id)).toEqual([mine.athlete.id]);
    const teams = await people.search({ q: "u10" }, { authData: A.owner });
    expect(teams.items.some((i) => i.kind === "team")).toBe(true);
    const guardian = await people.search({ q: "mona" }, { authData: A.owner });
    expect(guardian.items.some((i) => i.kind === "guardian" && i.athleteId)).toBe(true);
    // Matching runs in SQL on the full-name expression (row 2.69): first + last together.
    const full = await people.search({ q: "zyrax quill" }, { authData: A.owner });
    expect(full.items.filter((i) => i.kind === "athlete").map((i) => i.id)).toEqual([
      mine.athlete.id,
    ]);
    // LIKE wildcards in the term are literal text, never a pattern.
    const wild = await people.search({ q: "z%x" }, { authData: A.owner });
    expect(wild.items.filter((i) => i.kind === "athlete")).toEqual([]);
  }, 120_000);

  it("is tenant-scoped, validated and permission-gated", async () => {
    await people.createAthlete(
      draft(A.teams.u10.id, {
        athlete: {
          firstName: "Wexford",
          lastName: "Only",
          dateOfBirth: "2017-03-02",
          gender: "male",
        },
      }) as never,
      { authData: A.frontDesk },
    );
    const other = await people.search({ q: "wexford" }, { authData: B.owner });
    expect(other.items).toEqual([]);
    expect(await code(people.search({ q: "a" }, { authData: A.owner }))).toBe("invalid_argument");
    expect(
      await code(
        people.search({ q: "wexford" }, { authData: A.guardianAuth(newPublicId("user")) }),
      ),
    ).toBe("permission_denied");
  }, 120_000);
});
