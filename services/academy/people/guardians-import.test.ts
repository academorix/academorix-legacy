import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { buildTestWorld, draft, idem, type TestWorld } from "./testing";

/*
 * Guardian CSV import (guardians-import.ts, row 12.28): dry run links nothing, a commit links
 * the valid rows once (same key = same answer), a retry with a new key reads them as already
 * linked, and a coach without guardians.manage is refused.
 */

let W: TestWorld;
let athleteId: string;
let csv: string;

beforeAll(async () => {
  W = await buildTestWorld("gimp");
  const r = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
  athleteId = r.athlete.id;
  csv = [
    "athlete,first_name,last_name,email,relationship,primary",
    `${athleteId},Khalid,Nasser,khalid.${idem()}@example.com,father,no`,
    "Nobody Here,Rana,Nasser,rana@example.com,mother,",
  ].join("\n");
});

const run = (dryRun: boolean, idempotencyKey = idem(), authData = W.frontDesk) =>
  people.importGuardians({ idempotencyKey, csv, dryRun }, { authData });

describe("importGuardians", () => {
  it("dry run reports rows and links nothing", async () => {
    const r = await run(true);
    expect([r.valid, r.invalid, r.created.length]).toEqual([1, 1, 0]);
    expect(r.rows[1]!.errors[0]!.field).toBe("athlete");
    const d = await people.getAthlete({ id: athleteId }, { authData: W.owner });
    expect(d.guardians.map((g) => g.user.firstName)).toEqual(["Mona"]);
  });

  it("links the valid rows once and a retry reads them as linked", async () => {
    const key = idem();
    const first = await run(false, key);
    expect(first.created).toHaveLength(1);
    expect(await run(false, key)).toEqual(first);
    const d = await people.getAthlete({ id: athleteId }, { authData: W.owner });
    expect(d.guardians.map((g) => [g.user.firstName, g.relationship, g.isPrimary])).toEqual([
      ["Mona", "mother", true],
      ["Khalid", "father", false],
    ]);
    expect((await run(true)).valid).toBe(0);
  });

  it("refuses a caller who can't manage guardians", async () => {
    await expect(run(true, idem(), W.coach)).rejects.toMatchObject({
      code: "permission_denied",
    });
  });
});
