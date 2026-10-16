import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { medical, safety } from "~encore/clients";

import { authAs, grant, idem } from "../../lib/testing";
import { soonSession } from "../../academy/scheduling/test-world";
import { careWorld, code, type CareWorld } from "../safety/test-world";
import { ClinicalRow } from "./entities";
import { getOrm } from "./orm";

/* Ported from the retired fixture adapter's medical tests (+ safety's medical-card cases). */

let w: CareWorld;
let adam: string;
const card = {
  allergies: [
    { name: "Peanuts", severity: "anaphylaxis", action: "Adrenaline pen in the kit bag" },
  ],
  conditions: [{ name: "Asthma", notes: "Reliever before running" }],
  medications: ["Salbutamol"],
  emergencyContacts: [{ name: "Sara Parent", relationship: "Mother", phone: "+971 50 111 2222" }],
  bloodType: "O+",
};
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  w = await careWorld("med");
  adam = w.u10.athletes[0]!;
});

describe("the medical card", () => {
  it("a guardian keeps it current; another family can't see it", async () => {
    const v = await medical.updateMedicalCard(
      { idempotencyKey: idem(), athleteId: adam, ...card },
      { authData: w.guardian },
    );
    expect(v.access.basis).toBe("guardian");
    expect(v.canEdit).toBe(true);
    expect(v.card?.allergies[0]?.name).toBe("Peanuts");
    expect(
      await code(medical.medicalCard({ athleteId: adam }, { authData: w.otherGuardian })),
    ).toBe("not_found");
    expect(
      await code(
        medical.updateMedicalCard(
          { idempotencyKey: idem(), athleteId: adam, ...card, emergencyContacts: [] },
          { authData: w.guardian },
        ),
      ),
    ).toBe("invalid_argument");
  });

  const consent = (granted: boolean, who = w.guardian) =>
    safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "medical_sharing", granted },
      { authData: who },
    );

  it("a coach sees it only inside the session window, and never another team's athlete", async () => {
    await consent(true);
    const locked = await medical.medicalCard({ athleteId: adam }, { authData: w.headCoach });
    expect(locked.access.allowed).toBe(false);
    expect(locked.card).toBeNull();
    const eventId = await soonSession(w, 20);
    const open = await medical.medicalCard({ athleteId: adam, eventId }, { authData: w.headCoach });
    expect(open.access).toMatchObject({ allowed: true, basis: "on_duty", eventId });
    expect(open.card?.conditions[0]?.name).toBe("Asthma");
    const u12Coach = authAs({ tenantID: w.tenantId, grants: [grant("coach", w.u12.path)] });
    expect(await code(medical.medicalCard({ athleteId: adam }, { authData: u12Coach }))).toBe(
      "not_found",
    );
  });

  it("inside the window the coach still needs the family's medical-sharing consent; withdrawing closes it at once", async () => {
    const eventId = await soonSession(w, 20);
    const read = () => medical.medicalCard({ athleteId: adam, eventId }, { authData: w.headCoach });
    const profile = () =>
      medical.medicalProfile({ athleteId: adam, eventId }, { authData: w.headCoach });

    await consent(false);
    const refused = await read();
    expect(refused.access).toMatchObject({ allowed: false, basis: "none", eventId });
    expect(refused.access.reason).toMatch(/medical sharing/i);
    expect(refused.access.window).toBeNull();
    expect(refused.card).toBeNull();
    const refusedProfile = await profile();
    expect(refusedProfile.profile).toBeNull();
    expect(refusedProfile.access.allowed).toBe(false);
    expect(JSON.stringify(refusedProfile)).not.toMatch(/Peanuts|Asthma|Salbutamol/);

    await consent(true);
    const granted = await read();
    expect(granted.access).toMatchObject({ allowed: true, basis: "on_duty" });
    expect(granted.card?.allergies[0]?.name).toBe("Peanuts");
    expect((await profile()).access.scope).toBe("emergency");

    await consent(false);
    expect((await read()).card).toBeNull();

    // The family, and medical staff, never need the consent.
    expect(
      (await medical.medicalCard({ athleteId: adam }, { authData: w.guardian })).card,
    ).not.toBeNull();
    expect(
      (await medical.medicalProfile({ athleteId: adam }, { authData: w.medic })).access.scope,
    ).toBe("full");
    // Another family's guardian can't change this child's consent.
    expect(await code(consent(true, w.otherGuardian))).toBe("not_found");
  });
});

describe("profile, clinical notes and clearances", () => {
  it("medical staff edit the profile; clinical notes stay theirs alone", async () => {
    const p = await medical.updateMedicalProfile(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        immunisations: [{ name: "Tetanus", givenOn: "2022-01-10", dueOn: day(10) }],
        emergencyPlan: {
          summary: "Asthma — reliever in the bag",
          steps: ["Sit upright", "Two puffs"],
          hospital: null,
        },
        clinicalNotes: "Mild exercise-induced bronchospasm; review in spring.",
      },
      { authData: w.medic },
    );
    expect(p.access).toMatchObject({ scope: "full", clinical: true });
    expect(p.profile?.clinicalNotes).toMatch(/bronchospasm/);
    const g = await medical.medicalProfile({ athleteId: adam }, { authData: w.guardian });
    expect(g.access.scope).toBe("full");
    expect(g.profile?.clinicalNotes).toBe("");
    expect(g.profile?.immunisations).toHaveLength(1);
  });

  it("owner and admin see status words only — never the profile or clinical notes", async () => {
    for (const who of [w.owner, w.admin]) {
      const v = await medical.medicalProfile({ athleteId: adam }, { authData: who });
      expect(v.access).toMatchObject({ scope: "status", clinical: false });
      expect(v.profile).toBeNull();
      expect(
        await code(
          medical.updateMedicalProfile(
            {
              idempotencyKey: idem(),
              athleteId: adam,
              immunisations: [],
              emergencyPlan: null,
              clinicalNotes: "x",
            },
            { authData: who },
          ),
        ),
      ).toBe("permission_denied");
    }
    // Even a raw query inside the tenant can't read clinical notes without the clinical flag.
    const n = await withTenant(await getOrm(), w.owner, async (em) => ({
      raw: (await em.execute("SELECT count(*)::int AS n FROM clinical_notes"))[0]!.n as number,
      orm: await em.count(ClinicalRow, {}),
    }));
    expect(n).toEqual({ raw: 0, orm: 0 });
  });

  it("clearances feed eligibility; an injury makes the athlete unavailable until RTP", async () => {
    const m = { authData: w.medic };
    const pre = await medical.recordClearance(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        kind: "pre_participation",
        outcome: "cleared",
        issuedOn: day(-5),
        reference: "CL-1",
      },
      m,
    );
    expect(pre.clearance).toBe("valid");
    expect(pre.clearances[0]?.expiresOn).toBeTruthy();
    const hurt = await medical.recordInjury(
      { idempotencyKey: idem(), athleteId: adam, label: "Ankle", occurredOn: day(-1) },
      m,
    );
    expect(hurt.status).toEqual({ status: "injured", note: "Ankle — not cleared to play" });
    const team = await medical.teamMedicalStatus({ teamId: w.u10.id }, { authData: w.headCoach });
    // A list never names the injury to a non-clinical viewer (the label is a diagnosis).
    expect(team.athletes.find((x) => x.athleteId === adam)?.status).toEqual({
      status: "injured",
      note: "Not cleared to play",
    });
    expect(
      await code(
        medical.recordClearance(
          {
            idempotencyKey: idem(),
            athleteId: adam,
            kind: "return_to_play",
            outcome: "cleared",
            issuedOn: day(0),
          },
          m,
        ),
      ),
    ).toBe("invalid_argument"); // which injury?
    const back = await medical.recordClearance(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        kind: "return_to_play",
        outcome: "cleared",
        issuedOn: day(0),
        injuryId: hurt.injuries[0]!.id,
      },
      m,
    );
    expect(back.status.status).toBe("cleared");
    expect(back.injuries[0]?.status).toBe("resolved");
    expect(
      await code(
        medical.recordClearance(
          {
            idempotencyKey: idem(),
            athleteId: adam,
            kind: "pre_participation",
            outcome: "cleared",
            issuedOn: day(0),
          },
          { authData: w.owner },
        ),
      ),
    ).toBe("permission_denied");
    // Status-level viewers see clearances without references.
    const owner = await medical.medicalProfile({ athleteId: adam }, { authData: w.owner });
    expect(owner.clearances.every((c) => c.reference === null)).toBe(true);
  });

  it("rosters: clinical columns for medical staff; a coach sees only their teams", async () => {
    const r = await medical.medicalRoster({}, { authData: w.medic });
    expect(r.clinical).toBe(true);
    expect(r.rows.find((x) => x.athleteId === adam)?.severeAllergy).toBe(true);
    const c = await medical.medicalRoster({}, { authData: w.headCoach });
    expect(c.clinical).toBe(false);
    expect(c.rows.every((x) => x.severeAllergy === null)).toBe(true);
    expect(c.rows.map((x) => x.athleteId)).not.toContain(w.u12.athletes[0]);
    expect(
      await code(medical.teamMedicalStatus({ teamId: w.u12.id }, { authData: w.headCoach })),
    ).toBe("not_found");
  });
});
