import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people, settings } from "~encore/clients";

import { ownLoginMinAge } from "./internal";
import { buildTestWorld, draft, idem, type TestWorld } from "./testing";

/*
 * Spec 057 V.26: `minor.ownLogin.minAge` decides from which age an athlete may have their own
 * login. Linking a younger athlete is refused; raising or lowering the academy value moves the line.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

const born = (yearsAgo: number) => `${new Date().getUTCFullYear() - yearsAgo}-01-01`;

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("ola");
});

let n = 0;
const athleteAged = async (years: number) =>
  (
    await people.createAthlete(
      draft(W.teams.swim.id, {
        athlete: {
          firstName: "Lina",
          lastName: `Age${"ABCDEFGH"[n++]}`,
          dateOfBirth: born(years),
          gender: "female",
        },
      }) as never,
      { authData: W.frontDesk },
    )
  ).athlete.id;

const link = (athleteId: string) =>
  people.linkAthleteLogin({ athleteId, userId: newPublicId("user") }, { authData: W.owner });

describe("own login minimum age", () => {
  it("parses the setting (8–18, else 13)", () => {
    expect(ownLoginMinAge(16)).toBe(16);
    expect(ownLoginMinAge(7)).toBe(13);
    expect(ownLoginMinAge("15")).toBe(13);
    expect(ownLoginMinAge(undefined)).toBe(13);
  });

  it("refuses a login below the academy's age and follows a changed value", async () => {
    const ten = await athleteAged(10);
    expect(await code(link(ten))).toBe("failed_precondition");
    const fifteen = await athleteAged(15);
    expect(await code(link(fifteen))).toBe("ok");

    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "minor.ownLogin.minAge", value: 16 },
      { authData: W.owner },
    );
    expect(await code(link(await athleteAged(15)))).toBe("failed_precondition");
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "minor.ownLogin.minAge", value: 8 },
      { authData: W.owner },
    );
    expect(await code(link(ten))).toBe("ok");
  });
});
