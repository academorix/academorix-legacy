import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { buildTestWorld, draft, idem, letters, type TestWorld } from "../../../__tests__/testing";

/*
 * The member's account data export (spec 057 V.30): an athlete's own login gets the same view of
 * their record as the profile (no guardian contacts, no documents, a minor's medical notes
 * withheld); a guardian gets what their own profile view gives (no custody note); an athlete who
 * has left is not exported. The staff-triggered export (data-export.test.ts) stays complete.
 */

const bornAgo = (years: number) => `${new Date().getUTCFullYear() - years}-01-01`;
const CUSTODY = "Collect only by the mother; the father has no access";

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("acctx");
});

const child = async (years: number, withLogin = true) => {
  const r = await people.createAthlete(
    draft(W.teams.swim.id, {
      athlete: {
        firstName: "Maya",
        lastName: `Khoury${letters()}`,
        dateOfBirth: bornAgo(years),
        gender: "female",
        medicalNotes: "Asthma: inhaler in bag",
      },
      guardians: [
        {
          firstName: "Mona",
          lastName: "Nasser",
          email: `mona.${idem()}@example.com`,
          phone: "+971 50 111 2222",
          relationship: "mother",
          // ACA-2584 (CTO ruling, FIG-88): staff never record a guardian's consent; none is sent.
          communication: { channels: ["whatsapp", "email"], language: "ar" },
          custodyNote: CUSTODY,
          canPickUp: true,
        },
      ],
    }) as never,
    { authData: W.frontDesk },
  );
  await W.claim(r.guardians[0]!.userId);
  const userId = newPublicId("user");
  if (withLogin)
    await people.linkAthleteLogin({ athleteId: r.athlete.id, userId }, { authData: W.owner });
  return { r, userId };
};

const exportFor = (userId: string) =>
  people.accountExportInternal({ tenantId: W.tenantId, userId, exportId: idem() });

describe("account export, the athlete's own login", () => {
  it("a minor gets no medical notes, guardian contacts, consents, custody note, documents or reasons", async () => {
    const { r, userId } = await child(15);
    const x = await exportFor(userId);
    expect(x.athletes).toHaveLength(1);
    const a = x.athletes[0]!;
    expect(a.athlete.id).toBe(r.athlete.id);
    expect(a.athlete.medicalNotes).toBeNull();
    expect(a.documents).toEqual([]);
    expect(a.guardians).toHaveLength(1);
    expect(a.guardians[0]).toMatchObject({
      relationship: "mother",
      user: { firstName: "Mona", lastName: "Nasser", phone: null, email: "" },
      consents: {},
      consentLog: {},
      custodyNote: null,
      canPickUp: false,
      isPayer: false,
      communication: { channels: [], language: "" },
    });
    for (const c of Object.values(a.consents))
      expect([c.by, c.at, c.byName]).toEqual([null, null, null]);
    const text = JSON.stringify(x);
    for (const w of ["Asthma", "@example.com", "111 2222", "Collect only", "N5550123"])
      expect(text).not.toContain(w);
  });

  it("an adult gets their medical notes, and nothing else more", async () => {
    const { userId } = await child(19);
    const a = (await exportFor(userId)).athletes[0]!;
    expect(a.athlete.medicalNotes).toBe("Asthma: inhaler in bag");
    expect(a.documents).toEqual([]);
    expect(a.guardians[0]!.user).toMatchObject({ phone: null, email: "" });
    expect(a.guardians[0]!.custodyNote).toBeNull();
  });

  it("an archived athlete is not exported", async () => {
    const { r, userId } = await child(17);
    await people.setAthleteStatus(
      { idempotencyKey: idem(), id: r.athlete.id, action: "archive", reason: "Moved away" },
      { authData: W.owner },
    );
    expect((await exportFor(userId)).athletes).toEqual([]);
  });
});

describe("account export, a guardian", () => {
  it("gets what their own profile view gives: contacts and documents, no custody note", async () => {
    const { r } = await child(10, false);
    const guardian = r.guardians[0]!.userId;
    const x = await exportFor(guardian);
    const a = x.athletes.find((e) => e.athlete.id === r.athlete.id)!;
    const profile = await people.athleteProfile(
      { id: r.athlete.id },
      { authData: W.guardianAuth(guardian) },
    );
    expect(a.athlete.medicalNotes).toBe("Asthma: inhaler in bag");
    expect(a.guardians[0]!.custodyNote).toBeNull();
    expect(JSON.stringify(x)).not.toContain("Collect only");
    expect(a.guardians[0]!.user.email).toBe(profile.guardians[0]!.user.email);
    expect(a.documents.map((d) => d.id)).toEqual(profile.documents.map((d) => d.id));
    // Staff reads keep the custody note.
    const staff = await people.athleteProfile({ id: r.athlete.id }, { authData: W.owner });
    expect(staff.guardians[0]!.custodyNote).toBe(CUSTODY);
  });
});
