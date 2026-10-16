import { describe, expect, it } from "vitest";

import {
  defaultExpiry,
  eligibilityClearance,
  immunisationsDue,
  injuryStatus,
  medicalProfileAccess,
  profileForScope,
  validateClearance,
  validateEmergencyPlan,
  type Clearance,
  type Injury,
  type MedicalProfile,
} from "./medical";
import { MEDICAL_CONSENT_REASON } from "../safety/medical";

const clr = (over: Partial<Clearance>): Clearance => ({
  id: "mcl_1",
  athleteId: "ath_a",
  kind: "pre_participation",
  outcome: "cleared",
  restrictions: null,
  issuedOn: "2026-01-10",
  expiresOn: "2027-01-10",
  issuedBy: "usr_doc",
  reference: null,
  injuryId: null,
  recordedAt: "2026-01-10T09:00:00.000Z",
  ...over,
});
const inj = (over: Partial<Injury>): Injury => ({
  id: "inj_1",
  athleteId: "ath_a",
  label: "Ankle",
  occurredOn: "2026-09-20",
  incidentId: null,
  status: "open",
  resolvedBy: null,
  resolvedOn: null,
  recordedBy: "usr_doc",
  ...over,
});

describe("clearances → eligibility", () => {
  it("latest pre-participation decides", () => {
    expect(eligibilityClearance([], "2026-09-28")).toBe("unknown");
    expect(eligibilityClearance([clr({})], "2026-09-28")).toBe("valid");
    expect(eligibilityClearance([clr({ expiresOn: "2026-09-01" })], "2026-09-28")).toBe("expired");
    expect(
      eligibilityClearance(
        [
          clr({}),
          clr({
            id: "mcl_2",
            issuedOn: "2026-09-01",
            outcome: "not_cleared",
            recordedAt: "2026-09-01T00:00:00Z",
          }),
        ],
        "2026-09-28",
      ),
    ).toBe("expired");
    // A return-to-play clearance doesn't count for eligibility.
    expect(eligibilityClearance([clr({ kind: "return_to_play" })], "2026-09-28")).toBe("unknown");
  });

  it("pre-participation is valid 12 months by default; RTP has no expiry", () => {
    expect(defaultExpiry("pre_participation", "2026-09-28")).toBe("2027-09-28");
    expect(defaultExpiry("return_to_play", "2026-09-28")).toBeNull();
  });

  it("validates drafts", () => {
    const today = "2026-09-28";
    expect(
      validateClearance({ kind: "return_to_play", outcome: "cleared", issuedOn: today }, today, []),
    ).toMatch(/injury/);
    expect(
      validateClearance(
        { kind: "return_to_play", outcome: "cleared", issuedOn: today, injuryId: "inj_1" },
        today,
        [{ id: "inj_1" }],
      ),
    ).toBeNull();
    expect(
      validateClearance(
        { kind: "pre_participation", outcome: "cleared_with_restrictions", issuedOn: today },
        today,
        [],
      ),
    ).toMatch(/restrictions/);
    expect(
      validateClearance(
        { kind: "pre_participation", outcome: "cleared", issuedOn: "2026-10-01" },
        today,
        [],
      ),
    ).toMatch(/future/);
  });
});

describe("injury status for Coach Studio", () => {
  it("injured while open, cleared for 14 days after RTP, then available", () => {
    expect(injuryStatus([inj({})], [], "2026-09-28")).toEqual({
      status: "injured",
      note: "Ankle — not cleared to play",
    });
    const resolved = inj({ status: "resolved", resolvedBy: "mcl_9", resolvedOn: "2026-09-25" });
    const rtp = clr({
      id: "mcl_9",
      kind: "return_to_play",
      issuedOn: "2026-09-25",
      injuryId: "inj_1",
      restrictions: "No contact for a week",
      outcome: "cleared_with_restrictions",
    });
    expect(injuryStatus([resolved], [rtp], "2026-09-28")).toEqual({
      status: "cleared",
      note: "No contact for a week",
    });
    expect(injuryStatus([resolved], [rtp], "2026-10-20").status).toBe("available");
  });
});

describe("profile access", () => {
  const base = {
    viewerUserId: "usr_coach",
    viewerRoles: ["coach" as const],
    isGuardian: false,
    isSelfAdult: false,
    canReadProfile: false,
    canReadStatus: true,
    athleteId: "ath_a",
    now: new Date("2026-09-28T16:45:00.000Z"),
    sharingConsent: true,
    sessions: [
      {
        eventId: "evt_1" as const,
        startsAt: "2026-09-28T17:00:00.000Z",
        endsAt: "2026-09-28T18:00:00.000Z",
        onDutyUserIds: ["usr_coach"],
        athleteIds: ["ath_a"],
      },
    ],
  };

  it("on-duty coach: emergency subset inside the window only", () => {
    const a = medicalProfileAccess(base);
    expect(a).toMatchObject({
      allowed: true,
      scope: "emergency",
      basis: "on_duty",
      eventId: "evt_1",
    });
    const later = medicalProfileAccess({ ...base, now: new Date("2026-09-28T19:00:00.000Z") });
    expect(later).toMatchObject({ allowed: false, scope: "status" });
  });

  it("on-duty coach inside the window still needs the family's medical-sharing consent", () => {
    const denied = medicalProfileAccess({ ...base, sharingConsent: false });
    expect(denied).toMatchObject({
      allowed: false,
      basis: "none",
      scope: "status",
      eventId: "evt_1",
      reason: MEDICAL_CONSENT_REASON,
    });
    // A viewer with no status permission learns nothing at all.
    expect(
      medicalProfileAccess({ ...base, sharingConsent: false, canReadStatus: false }).scope,
    ).toBe("none");
    // Guardians, an adult athlete and medical staff are not gated by it.
    expect(medicalProfileAccess({ ...base, sharingConsent: false, isGuardian: true }).scope).toBe(
      "full",
    );
    expect(medicalProfileAccess({ ...base, sharingConsent: false, isSelfAdult: true }).scope).toBe(
      "full",
    );
    expect(
      medicalProfileAccess({ ...base, sharingConsent: false, canReadProfile: true }).scope,
    ).toBe("full");
  });

  it("medical staff need the permission — a role name alone isn't enough", () => {
    expect(medicalProfileAccess({ ...base, viewerRoles: ["medical"], sessions: [] }).scope).toBe(
      "status",
    );
    expect(medicalProfileAccess({ ...base, canReadProfile: true, sessions: [] })).toMatchObject({
      scope: "full",
      clinical: true,
    });
  });

  it("owner without the restricted permission sees status only; others nothing", () => {
    const owner = { ...base, viewerRoles: ["owner" as const], sessions: [] };
    expect(medicalProfileAccess(owner).scope).toBe("status");
    expect(medicalProfileAccess({ ...owner, canReadStatus: false }).scope).toBe("none");
  });

  it("guardians and adult athletes read the full profile, without clinical notes", () => {
    const a = medicalProfileAccess({ ...base, isGuardian: true });
    expect(a).toMatchObject({ scope: "full", clinical: false });
    const profile: MedicalProfile = {
      card: {
        allergies: [],
        conditions: [],
        medications: [],
        emergencyContacts: [],
        bloodType: null,
      },
      immunisations: [{ name: "Tetanus", givenOn: "2020-01-01", dueOn: "2030-01-01" }],
      emergencyPlan: null,
      clinicalNotes: "private",
    };
    expect(profileForScope(profile, a)?.clinicalNotes).toBe("");
    expect(
      profileForScope(profile, { scope: "emergency", clinical: false })?.immunisations,
    ).toEqual([]);
    expect(profileForScope(profile, { scope: "status", clinical: false })).toBeNull();
  });
});

describe("profile rules", () => {
  it("emergency plan and immunisations due", () => {
    expect(validateEmergencyPlan({ summary: "Asthma", steps: [], hospital: null })).toMatch(/step/);
    expect(validateEmergencyPlan(null)).toBeNull();
    expect(
      immunisationsDue(
        [
          { name: "A", givenOn: null, dueOn: "2026-10-10" },
          { name: "B", givenOn: null, dueOn: "2027-10-10" },
        ],
        "2026-09-28",
      ).map((i) => i.name),
    ).toEqual(["A"]);
  });
});
