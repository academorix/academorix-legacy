import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { MIN_PUBLIC_TEAM_CAPACITY } from "../actions/registrations.action";
import { buildTestWorld, idem, letters, type TestWorld } from "../../../__tests__/testing";

/*
 * Security review: `GET /people/public/:tenantId/registration-options` answers anyone who holds
 * a `ten_…` id. It lists only teams meant for the public (not a 1:1 or private group), with
 * public labels (age group + level, never the staff-typed team name), and only that academy's.
 */

let A: TestWorld;
let B: TestWorld;
let secret1to1: string;
let privateGroup: string;
let publicTeam: string;
let otherTenantTeam: string;

const teamsOf = (o: Awaited<ReturnType<typeof people.publicRegistrationOptions>>) =>
  o.programmes.flatMap((p) => p.teams);

beforeAll(async () => {
  A = await buildTestWorld("pubo-a");
  B = await buildTestWorld("pubo-b");
  secret1to1 = `Lina Saeed ${letters(5)}`;
  privateGroup = `Saeed family group ${letters(5)}`;
  publicTeam = `U11 Girls ${letters(5)}`;
  otherTenantTeam = `B only ${letters(5)}`;
  await A.addTeam({ name: secret1to1, capacity: 1, ageGroup: "U9", level: "private" });
  await A.addTeam({ name: privateGroup, capacity: MIN_PUBLIC_TEAM_CAPACITY - 1 });
  await A.addTeam({ name: publicTeam, capacity: MIN_PUBLIC_TEAM_CAPACITY, ageGroup: "U11" });
  await B.addTeam({ name: otherTenantTeam, capacity: 30, ageGroup: "U15", level: "elite" });
});

describe("public registration options (no sign-in)", () => {
  it("leaves out 1:1 and very small groups, and the names staff typed for them", async () => {
    const opts = await people.publicRegistrationOptions({ tenantId: A.tenantId });
    const json = JSON.stringify(opts);
    expect(json).not.toContain(secret1to1);
    expect(json).not.toContain(privateGroup);
    expect(teamsOf(opts).every((t) => t.id !== A.teams.u12.id)).toBe(true); // capacity 2
    expect(teamsOf(opts).length).toBeGreaterThan(0);
  });

  it("returns public fields only: a public label, never the internal team name", async () => {
    const opts = await people.publicRegistrationOptions({ tenantId: A.tenantId });
    const json = JSON.stringify(opts);
    for (const internal of [publicTeam, "U10 Boys", "U10 Marina", "Swim Squad"])
      expect(json).not.toContain(internal);
    for (const t of teamsOf(opts)) {
      expect(Object.keys(t).sort()).toEqual(["ageGroup", "branchName", "full", "id", "name"]);
      expect(t.name.startsWith(t.ageGroup)).toBe(true);
    }
    expect(teamsOf(opts).some((t) => t.ageGroup === "U11" && t.name === "U11 · development")).toBe(
      true,
    );
  });

  it("is tenant-isolated: A's id never returns B's teams, and the reverse", async () => {
    const a = JSON.stringify(await people.publicRegistrationOptions({ tenantId: A.tenantId }));
    const b = await people.publicRegistrationOptions({ tenantId: B.tenantId });
    expect(a).not.toContain(otherTenantTeam);
    expect(a).not.toContain("U15");
    expect(teamsOf(b).map((t) => t.ageGroup)).toContain("U15");
    const aIds = new Set(
      teamsOf(await people.publicRegistrationOptions({ tenantId: A.tenantId })).map((t) => t.id),
    );
    expect(teamsOf(b).some((t) => aIds.has(t.id))).toBe(false);
  });

  it("the public link will not place a child into a team it does not list", async () => {
    const small = await A.addTeam({ name: `Private ${letters(5)}`, capacity: 1 });
    const body = {
      idempotencyKey: idem(),
      tenantId: A.tenantId,
      child: {
        firstName: "Lina",
        lastName: `Saeed${letters(4)}`,
        dateOfBirth: "2017-02-02",
        gender: "female",
      },
      guardian: {
        firstName: "Nadia",
        lastName: "Saeed",
        email: `nadia.${letters(6)}@example.com`,
        phone: null,
      },
      sportKey: "football",
      marketingConsent: false,
      acceptTerms: true,
      preferredTeamId: small.id,
    };
    await expect(people.submitPublicRegistration(body as never)).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("an unknown or malformed academy id answers not_found / invalid, never a team", async () => {
    await expect(
      people.publicRegistrationOptions({ tenantId: "ten_notarealid" }),
    ).rejects.toBeDefined();
  });
});

describe("signed-in registration options: names depend on the caller's roster permission", () => {
  const namesOf = (o: Awaited<ReturnType<typeof people.registrationOptions>>) =>
    teamsOf(o as never).map((t) => t.name);

  it("a guardian never sees a small group or a staff-typed name", async () => {
    const o = await people.registrationOptions({
      authData: A.guardianAuth(newPublicId("user"), "Mona Nasser"),
    });
    const json = JSON.stringify(o);
    for (const hidden of [secret1to1, privateGroup, publicTeam, "U10 Boys", "U12 Girls"])
      expect(json).not.toContain(hidden);
    expect(namesOf(o)).toContain("U11 · development");
    expect(teamsOf(o as never).every((t) => t.id !== A.teams.u12.id)).toBe(true);
  });

  it("staff with teams.view see every team under its real name", async () => {
    const o = await people.registrationOptions({ authData: A.owner });
    expect(namesOf(o)).toEqual(
      expect.arrayContaining([secret1to1, privateGroup, publicTeam, "U10 Boys", "U12 Girls"]),
    );
  });

  it("a team's coach sees that team's real name, another guardian does not", async () => {
    const o = await people.registrationOptions({ authData: A.coach });
    expect(namesOf(o)).toContain("U10 Boys");
    expect(namesOf(o)).not.toContain(secret1to1);
  });

  it("is tenant-isolated for a signed-in caller too", async () => {
    const o = await people.registrationOptions({ authData: A.owner });
    expect(JSON.stringify(o)).not.toContain(otherTenantTeam);
  });
});
