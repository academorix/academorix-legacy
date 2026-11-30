import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import {
  MIN_PUBLIC_TEAM_CAPACITY,
  publicAgeGroup,
  submittedAudit,
} from "../actions/registrations.action";
import { buildTestWorld, idem, letters, type TestWorld } from "../../../__tests__/testing";

/*
 * Security review follow-ups on the public registration link: a duplicate answers like a fresh
 * submit (F9), free-text age groups never reach the public (F10), and the audit entry never
 * carries the medical note (F11).
 */

let A: TestWorld;

beforeAll(async () => {
  A = await buildTestWorld("pubh-a");
});

const bodyFor = (
  child: { firstName: string; lastName: string; dateOfBirth: string },
  preferredTeamId?: string,
) => ({
  preferredTeamId,
  idempotencyKey: idem(),
  tenantId: A.tenantId,
  child: { ...child, gender: "female", medicalNotes: "sentinel-medical-note-never-printed" },
  guardian: {
    firstName: "Nadia",
    lastName: "Saeed",
    email: `nadia.${letters(6)}@example.com`,
    phone: null,
  },
  sportKey: "football",
  marketingConsent: false,
  acceptTerms: true,
});

describe("public submit does not confirm an existing request (F9)", () => {
  it("a second submit for the same named child is accepted with the same shape as the first", async () => {
    const child = { firstName: "Lina", lastName: `Saeed${letters(5)}`, dateOfBirth: "2017-02-02" };
    // A listed team gives the request its scope (a test academy has no root scope to fall back on).
    const team = await A.addTeam({
      name: `Open ${letters(5)}`,
      capacity: MIN_PUBLIC_TEAM_CAPACITY,
    });
    const first = await people.submitPublicRegistration(bodyFor(child, team.id) as never);
    const second = await people.submitPublicRegistration(bodyFor(child, team.id) as never);
    expect(Object.keys(second)).toEqual(Object.keys(first));
    expect(typeof second.id).toBe("string");
    expect(second.id).not.toBe(first.id);
  });
});

describe("free-text age groups stay private (F10)", () => {
  it("publicAgeGroup keeps U<number> only, case as stored", () => {
    expect(publicAgeGroup("U11")).toBe("U11");
    expect(publicAgeGroup("U9")).toBe("U9");
    for (const bad of ["u11", "Lina Saeed", "U11 Girls", "U", "U11\n", "", " U11"])
      expect(publicAgeGroup(bad)).toBe("");
  });

  it("the public options omit an age group that names someone, in the field and the label", async () => {
    const typed = `Lina Saeed ${letters(5)}`;
    const team = await A.addTeam({
      name: `Plain ${letters(5)}`,
      capacity: MIN_PUBLIC_TEAM_CAPACITY,
      ageGroup: typed,
      level: "development",
    });
    const opts = await people.publicRegistrationOptions({ tenantId: A.tenantId });
    expect(JSON.stringify(opts)).not.toContain(typed);
    const row = opts.programmes.flatMap((p) => p.teams).find((t) => t.id === team.id);
    expect(row).toBeDefined();
    expect(row!.ageGroup).toBe("");
    expect(row!.name).toBe("development");
  });
});

describe("the registration audit entry carries no medical note (F11)", () => {
  it("submittedAudit leaves the note out of the child diff", () => {
    const note = "sentinel-medical-note-never-printed";
    const entry = submittedAudit({
      id: "reg_x",
      scopePath: "/",
      channel: "public_link",
      sportKey: "football",
      child: {
        firstName: "Lina",
        lastName: "Saeed",
        dateOfBirth: "2017-02-02",
        gender: "female",
        medicalNotes: note,
      },
      athleteId: null,
      formKey: null,
      formVersion: null,
    } as never);
    expect(JSON.stringify(entry)).not.toContain(note);
    expect(JSON.stringify(entry)).not.toContain("medicalNotes");
    const child = entry.changes.find((c) => c.field === "child")!;
    expect(child.after).toEqual({
      firstName: "Lina",
      lastName: "Saeed",
      dateOfBirth: "2017-02-02",
      gender: "female",
    });
  });
});
