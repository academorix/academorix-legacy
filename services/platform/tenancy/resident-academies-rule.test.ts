import { describe, expect, it } from "vitest";

import {
  HOST_BOOKING_FIELDS,
  RESIDENT_CONSENT_VERSION,
  consentRecordProblems,
  hostBookingView,
  inviteProblem,
  mayShareAthleteRecord,
  memberDataIn,
  nextResidentStatus,
  residentConsentText,
  type ResidentAcademyFacts,
  type ResidentRecordConsent,
} from "./resident-academies-rule";

const academy = (over: Partial<ResidentAcademyFacts> = {}): ResidentAcademyFacts => ({
  tenantId: "ten_host",
  status: "active",
  sandbox: false,
  demo: false,
  dataRegion: "primary",
  ...over,
});

const consent = (over: Partial<ResidentRecordConsent> = {}): ResidentRecordConsent => ({
  athleteId: "ath_one",
  guardianUserId: "usr_mona",
  hostTenantId: "ten_host",
  textVersion: RESIDENT_CONSENT_VERSION,
  givenAt: "2026-12-05T10:00:00.000Z",
  withdrawnAt: null,
  ...over,
});

describe("resident academies: status moves", () => {
  it("only the resident accepts or declines an invitation", () => {
    expect(nextResidentStatus("invited", "accept", "resident")).toBe("active");
    expect(nextResidentStatus("invited", "decline", "resident")).toBe("declined");
    expect(nextResidentStatus("invited", "accept", "host")).toBeNull();
    expect(nextResidentStatus("invited", "decline", "host")).toBeNull();
  });

  it("either side ends an open agreement; a closed one never reopens", () => {
    for (const role of ["host", "resident"] as const) {
      expect(nextResidentStatus("invited", "end", role)).toBe("ended");
      expect(nextResidentStatus("active", "end", role)).toBe("ended");
      expect(nextResidentStatus("ended", "end", role)).toBeNull();
      expect(nextResidentStatus("declined", "accept", role)).toBeNull();
      expect(nextResidentStatus("ended", "accept", role)).toBeNull();
    }
    expect(nextResidentStatus("active", "accept", "resident")).toBeNull();
  });
});

describe("resident academies: who can be invited", () => {
  const host = academy();
  it("an active live academy in the same region can", () => {
    expect(inviteProblem(host, academy({ tenantId: "ten_res" }))).toBeNull();
  });
  it("unknown, inactive, sandbox or demo-mismatched academies are not_found (no leak)", () => {
    expect(inviteProblem(host, null)).toBe("not_found");
    expect(inviteProblem(host, academy({ tenantId: "ten_res", status: "suspended" }))).toBe(
      "not_found",
    );
    expect(inviteProblem(host, academy({ tenantId: "ten_res", sandbox: true }))).toBe("not_found");
    expect(inviteProblem(academy({ sandbox: true }), academy({ tenantId: "ten_res" }))).toBe(
      "not_found",
    );
    expect(inviteProblem(host, academy({ tenantId: "ten_res", demo: true }))).toBe("not_found");
  });
  it("names the same academy and another data region", () => {
    expect(inviteProblem(host, academy())).toBe("same_academy");
    expect(inviteProblem(host, academy({ tenantId: "ten_res", dataRegion: "doha" }))).toBe(
      "other_region",
    );
  });
});

describe("rule 1: the host sees only the booking", () => {
  it("keeps the slot, the pitch and the resident's public name, nothing else", () => {
    const view = hostBookingView({
      startsAt: "2026-12-06T16:00:00.000Z",
      endsAt: "2026-12-06T17:30:00.000Z",
      pitchId: "res_pitch1",
      pitchName: "Pitch 1",
      residentName: "Falcons Academy",
      teamName: "U12 Girls",
      coachUserId: "usr_coach",
      athleteIds: ["ath_one", "ath_two"],
      headcount: 18,
      notes: "Bring bibs",
    });
    expect(Object.keys(view).sort()).toEqual([...HOST_BOOKING_FIELDS].sort());
    expect(view).toEqual({
      startsAt: "2026-12-06T16:00:00.000Z",
      endsAt: "2026-12-06T17:30:00.000Z",
      pitchId: "res_pitch1",
      pitchName: "Pitch 1",
      residentName: "Falcons Academy",
    });
    expect(memberDataIn(view)).toEqual([]);
  });
});

describe("rule 2: no member data crosses", () => {
  it("finds member ids anywhere and fields that hold a person's details", () => {
    expect(memberDataIn({ academyName: "Falcons", status: "active" })).toEqual([]);
    expect(memberDataIn({ list: [{ id: "ath_abc123" }] })).toEqual(["$.list[0].id"]);
    expect(memberDataIn({ note: "see usr_x1 please" })).toEqual(["$.note"]);
    expect(memberDataIn({ email: "a@example.com", ok: 1 })).toEqual(["$.email"]);
    expect(memberDataIn({ guardians: [] })).toEqual(["$.guardians"]);
    // A word that merely contains a prefix is not an id.
    expect(memberDataIn({ path: "academy.path_one" })).toEqual([]);
  });
});

describe("rule 3: an athlete's record crosses only with the guardian's consent for that academy", () => {
  const base = { athleteId: "ath_one", hostTenantId: "ten_host" };

  it("needs an active agreement", () => {
    expect(
      mayShareAthleteRecord({ ...base, agreementStatus: null, consents: [consent()] }),
    ).toEqual({ allowed: false, reason: "no_agreement" });
    for (const s of ["invited", "declined", "ended"] as const)
      expect(
        mayShareAthleteRecord({ ...base, agreementStatus: s, consents: [consent()] }).reason,
      ).toBe("agreement_not_active");
  });

  it("allows only a standing consent for THIS child and THIS academy", () => {
    const ok = mayShareAthleteRecord({ ...base, agreementStatus: "active", consents: [consent()] });
    expect(ok.allowed).toBe(true);
    expect(
      mayShareAthleteRecord({
        ...base,
        agreementStatus: "active",
        consents: [consent({ hostTenantId: "ten_other" }), consent({ athleteId: "ath_two" })],
      }),
    ).toEqual({ allowed: false, reason: "no_consent" });
  });

  it("a withdrawal stops sharing; a newer consent after it counts again", () => {
    const withdrawn = consent({ withdrawnAt: "2026-12-06T09:00:00.000Z" });
    expect(
      mayShareAthleteRecord({ ...base, agreementStatus: "active", consents: [withdrawn] }).reason,
    ).toBe("withdrawn");
    const again = consent({ givenAt: "2026-12-07T09:00:00.000Z" });
    expect(
      mayShareAthleteRecord({ ...base, agreementStatus: "active", consents: [withdrawn, again] })
        .allowed,
    ).toBe(true);
  });

  it("a record without who, when or the wording version never counts", () => {
    expect(consentRecordProblems(consent())).toEqual([]);
    expect(
      consentRecordProblems({ athleteId: "ath_one", hostTenantId: "ten_host", givenAt: "x" }),
    ).toEqual(["who", "when", "wordingVersion"]);
    expect(
      mayShareAthleteRecord({
        ...base,
        agreementStatus: "active",
        consents: [consent({ textVersion: "" })],
      }).reason,
    ).toBe("no_consent");
  });

  it("the sentence names both academies", () => {
    const t = residentConsentText("Falcons Academy", "Dunes Sports Club");
    expect(t).toContain("Falcons Academy");
    expect(t).toContain("Dunes Sports Club");
    expect(t).toMatch(/withdraw/);
  });
});
