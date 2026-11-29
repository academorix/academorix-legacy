import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { buildTestWorld, draft, type TestWorld } from "../testing";

/*
 * Internal `anyAthleteUnder18` (the assistant's match-report retention): one boolean, tenant from
 * the caller's AuthData, an id from another academy or an unknown id counts as under 18 (the
 * longer period) and answers exactly like a missing one: no existence leak.
 */

const born = (yearsAgo: number) => `${new Date().getUTCFullYear() - yearsAgo}-01-01`;

let A: TestWorld;
let B: TestWorld;
let n = 0;
const athleteIn = async (W: TestWorld, years: number, minor: boolean) =>
  (
    await people.createAthlete(
      draft(minor ? W.teams.swim.id : null, {
        athlete: {
          firstName: "Lina",
          lastName: `Under${"ABCDEFGH"[n++]}`,
          dateOfBirth: born(years),
          gender: "female",
        },
        ...(minor ? {} : { guardians: [] }),
      }) as never,
      { authData: W.frontDesk },
    )
  ).athlete.id;

const ask = (W: TestWorld, athleteIds: string[]) =>
  people.anyAthleteUnder18({ athleteIds }, { authData: W.owner });

let child = "";
let adult1 = "";
let adult2 = "";
let adultB = "";

beforeAll(async () => {
  A = await buildTestWorld("u18a");
  B = await buildTestWorld("u18b");
  child = await athleteIn(A, 12, true);
  adult1 = await athleteIn(A, 30, false);
  adult2 = await athleteIn(A, 25, false);
  adultB = await athleteIn(B, 40, false);
});

describe("anyAthleteUnder18", () => {
  it("true when any is under 18, false for adults only and for none", async () => {
    expect(await ask(A, [adult1, child])).toEqual({ anyUnder18: true });
    expect(await ask(A, [child])).toEqual({ anyUnder18: true });
    expect(await ask(A, [adult1, adult2])).toEqual({ anyUnder18: false });
    expect(await ask(A, [])).toEqual({ anyUnder18: false });
  });

  it("an unknown id counts as under 18", async () => {
    expect(await ask(A, [adult1, newPublicId("athlete")])).toEqual({ anyUnder18: true });
  });

  it("another academy's id is ignored like an unknown one: the answer carries no existence", async () => {
    // B's adult is not visible to A (RLS): same answer as an id that exists nowhere.
    const foreign = await ask(A, [adult1, adultB]);
    const missing = await ask(A, [adult1, newPublicId("athlete")]);
    expect(foreign).toEqual(missing);
    expect(foreign).toEqual({ anyUnder18: true });
    // And B asking about A's child sees only its own adult as known.
    expect(await ask(B, [adultB])).toEqual({ anyUnder18: false });
    expect(await ask(B, [adultB, child])).toEqual({ anyUnder18: true });
  });

  it("more than 1000 ids is refused", async () => {
    const many = Array.from({ length: 1001 }, () => newPublicId("athlete"));
    await expect(ask(A, many)).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
