import { describe, expect, it } from "vitest";

import {
  clearanceExpired,
  defaultExpiry,
  clearanceReminderIntents,
  dueClearanceStep,
  eligibilityClearance,
  immunisationsDue,
  injuryStatus,
  injuryTimeline,
  linkableIncidents,
  medicalProfileAccess,
  profileForScope,
  validateClearance,
  validateEmergencyPlan,
  validateInjuryEntry,
  writableInjuryEntryKinds,
  type Clearance,
  type Injury,
  type InjuryEntry,
  type MedicalProfile,
} from "../medical";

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

describe("clearanceExpired (FU-W9-7: the server's word on each row)", () => {
  it("passes the day after its expiry date, never with no date", () => {
    expect(clearanceExpired({ expiresOn: "2026-09-28" }, "2026-09-28")).toBe(false);
    expect(clearanceExpired({ expiresOn: "2026-09-27" }, "2026-09-28")).toBe(true);
    expect(clearanceExpired({ expiresOn: null }, "2026-09-28")).toBe(false);
  });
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
    expect(defaultExpiry("pre_participation", "2026-1")).toBeNull();
    expect(defaultExpiry("pre_participation", "")).toBeNull();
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
    medicalSharing: false,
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
      version: 1,
      cardVersion: 1,
    };
    expect(profileForScope(profile, a)?.clinicalNotes).toBe("");
    expect(
      profileForScope(profile, { scope: "emergency", clinical: false, cardScope: "full" })
        ?.immunisations,
    ).toEqual([]);
    expect(
      profileForScope(profile, { scope: "status", clinical: false, cardScope: "none" }),
    ).toBeNull();
  });

  describe("D6: Medical sharing consent and the on-duty coach (ACA-2107)", () => {
    const full: MedicalProfile = {
      card: {
        allergies: [{ name: "Peanuts", severity: "anaphylaxis", action: "Adrenaline pen" }],
        conditions: [{ name: "Asthma", notes: "Reliever before running" }],
        medications: ["Salbutamol"],
        emergencyContacts: [{ name: "Sara Parent", relationship: "Mother", phone: "+97150111222" }],
        bloodType: "O+",
      },
      immunisations: [{ name: "Tetanus", givenOn: "2020-01-01", dueOn: "2030-01-01" }],
      emergencyPlan: { summary: "Anaphylaxis", steps: ["Pen", "Call 998"], hospital: null },
      clinicalNotes: "private",
      version: 1,
      cardVersion: 1,
    };

    it("refused (or no decision): emergency information and the emergency plan only", () => {
      const a = medicalProfileAccess(base);
      expect(a).toMatchObject({ allowed: true, scope: "emergency", cardScope: "emergency" });
      const p = profileForScope(full, a)!;
      expect(p.card.allergies).toEqual(full.card.allergies);
      // ACA-3195: the on-duty coach gets each number masked for the screen, still dialable.
      expect(p.card.emergencyContacts).toEqual([
        { ...full.card.emergencyContacts[0], phoneMasked: "+97150••••22" },
      ]);
      expect(p.emergencyPlan).toEqual(full.emergencyPlan);
      expect(p.card.conditions).toEqual([]);
      expect(p.card.medications).toEqual([]);
      expect(p.card.bloodType).toBeNull();
      expect(p.immunisations).toEqual([]);
      expect(p.clinicalNotes).toBe("");
    });

    it("granted: the whole card inside the session window, still no immunisations or notes", () => {
      const a = medicalProfileAccess({ ...base, medicalSharing: true });
      expect(a).toMatchObject({ allowed: true, scope: "emergency", cardScope: "full" });
      const p = profileForScope(full, a)!;
      expect(p.card).toEqual({
        ...full.card,
        emergencyContacts: [{ ...full.card.emergencyContacts[0], phoneMasked: "+97150••••22" }],
      });
      expect(p.emergencyPlan).toEqual(full.emergencyPlan);
      expect(p.immunisations).toEqual([]);
      expect(p.clinicalNotes).toBe("");
    });

    it("consent never opens the card outside the window", () => {
      const later = medicalProfileAccess({
        ...base,
        medicalSharing: true,
        now: new Date("2026-09-28T19:00:00.000Z"),
      });
      expect(later).toMatchObject({ allowed: false, scope: "status", cardScope: "none" });
      expect(profileForScope(full, later)).toBeNull();
    });

    it("guardians and medical staff see the whole card whatever the consent", () => {
      expect(medicalProfileAccess({ ...base, isGuardian: true }).cardScope).toBe("full");
      expect(medicalProfileAccess({ ...base, canReadProfile: true }).cardScope).toBe("full");
    });

    it("ACA-3195: only the on-duty read masks the numbers; guardians and medical staff do not", () => {
      for (const who of [{ isGuardian: true }, { canReadProfile: true }]) {
        const p = profileForScope(full, medicalProfileAccess({ ...base, ...who }))!;
        expect(p.card.emergencyContacts).toEqual(full.card.emergencyContacts);
        expect(p.card.emergencyContacts[0]).not.toHaveProperty("phoneMasked");
      }
    });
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

describe("injury lifecycle timeline", () => {
  const today = "2026-03-10";
  const injury = { occurredOn: "2026-03-01" };
  const ok = { kind: "progress", body: "Jogging pain-free", enteredOn: "2026-03-05" };

  it("accepts a coach-safe update and a scan with a file", () => {
    expect(validateInjuryEntry(ok, today, injury)).toBeNull();
    expect(
      validateInjuryEntry(
        { kind: "media", body: "", fileId: "fil_1", enteredOn: today },
        today,
        injury,
      ),
    ).toBeNull();
  });

  it("rejects unknown kinds, bad dates and misplaced files", () => {
    expect(validateInjuryEntry({ ...ok, kind: "x" }, today, injury)).toMatch(/Choose/);
    expect(validateInjuryEntry({ ...ok, enteredOn: "2026-03-11" }, today, injury)).toMatch(
      /future/,
    );
    expect(validateInjuryEntry({ ...ok, enteredOn: "2026-02-28" }, today, injury)).toMatch(
      /before/,
    );
    expect(validateInjuryEntry({ ...ok, kind: "media", body: "" }, today, injury)).toMatch(
      /Attach/,
    );
    expect(validateInjuryEntry({ ...ok, fileId: "fil_1" }, today, injury)).toMatch(/file/);
    expect(validateInjuryEntry({ ...ok, body: "x".repeat(201) }, today, injury)).toMatch(/200/);
    expect(
      validateInjuryEntry({ ...ok, kind: "diagnosis", body: "x".repeat(201) }, today, injury),
    ).toBeNull();
  });

  it("hides clinical kinds from non-clinical viewers and orders by date", () => {
    const e = (id: string, kind: InjuryEntry["kind"], enteredOn: string): InjuryEntry => ({
      id: id as never,
      injuryId: "inj_1" as never,
      kind,
      body: kind,
      fileId: null,
      enteredOn,
      recordedBy: "usr_doc" as never,
      recordedAt: `${enteredOn}T09:00:00.000Z`,
    });
    const all = [
      e("ine_3", "progress", "2026-03-08"),
      e("ine_1", "diagnosis", "2026-03-02"),
      e("ine_2", "restriction", "2026-03-03"),
    ];
    expect(injuryTimeline(all, true).map((x) => x.id)).toEqual(["ine_1", "ine_2", "ine_3"]);
    expect(injuryTimeline(all, false).map((x) => x.kind)).toEqual(["restriction", "progress"]);
  });
});

describe("clearance lifecycle (row 2.55)", () => {
  const c = [clr({ expiresOn: "2027-01-10" })];
  it("one step per threshold, then the lapse once", () => {
    const sent: string[] = [];
    const walk = (day: string) => {
      const s = dueClearanceStep(c, day, sent);
      if (s !== null) sent.push(String(s));
      return s;
    };
    expect(walk("2026-11-01")).toBeNull();
    expect(walk("2026-12-11")).toBe(30);
    expect(walk("2026-12-12")).toBeNull();
    expect(walk("2026-12-27")).toBe(14);
    expect(walk("2027-01-03")).toBe(7);
    expect(walk("2027-01-10")).toBe(0);
    expect(walk("2027-01-10")).toBeNull();
    expect(eligibilityClearance(c, "2027-01-10")).toBe("valid");
    expect(walk("2027-01-11")).toBe("lapsed");
    expect(eligibilityClearance(c, "2027-01-11")).toBe("expired");
    expect(walk("2027-01-12")).toBeNull();
    expect(sent).toEqual(["30", "14", "7", "0", "lapsed"]);
  });

  it("a missed run sends only the tightest threshold; superseded or not-cleared owe nothing", () => {
    expect(dueClearanceStep(c, "2027-01-05", [])).toBe(7);
    const renewed = [...c, clr({ id: "mcl_2", issuedOn: "2026-12-20", expiresOn: "2027-12-20" })];
    expect(dueClearanceStep(renewed, "2027-01-10", [])).toBeNull();
    expect(dueClearanceStep([clr({ outcome: "not_cleared" })], "2027-01-11", [])).toBeNull();
    expect(dueClearanceStep([clr({ kind: "return_to_play" })], "2027-01-11", [])).toBeNull();
  });
});

describe("clearance reminder intents", () => {
  const base = {
    clearanceId: "mcl_1",
    athleteId: "ath_a",
    expiresOn: "2027-01-10",
    staffUserIds: ["usr_doc"],
    familyUserIds: ["usr_g1", "usr_g1"],
    at: "2027-01-03T04:00:00.000Z",
  };
  it("staff at every threshold, the family only on the day; no clinical detail", () => {
    const seven = clearanceReminderIntents({ ...base, step: 7 });
    expect(seven.map((i) => [i.category, i.kind, i.recipientUserId])).toEqual([
      ["staff", "clearance_due", "usr_doc"],
    ]);
    const day = clearanceReminderIntents({ ...base, step: 0 });
    expect(day.map((i) => i.recipientUserId)).toEqual(["usr_doc", "usr_g1"]);
    expect(new Set(day.map((i) => i.dedupeKey)).size).toBe(2);
    expect(seven[0]!.dedupeKey).not.toBe(day[0]!.dedupeKey);
    expect(JSON.stringify(day)).not.toMatch(/outcome|restriction|Ankle/i);
  });
});

describe("injury ↔ incident link and writable kinds (row 12.5)", () => {
  it("clinical writers get every kind; coach-safe writers only restriction / progress", () => {
    expect(writableInjuryEntryKinds({ clinical: true, coachSafe: true })).toEqual([
      "diagnosis",
      "treatment",
      "media",
      "restriction",
      "progress",
    ]);
    expect(writableInjuryEntryKinds({ clinical: false, coachSafe: true })).toEqual([
      "restriction",
      "progress",
    ]);
    expect(writableInjuryEntryKinds({ clinical: true, coachSafe: false }, false)).toEqual([
      "diagnosis",
      "treatment",
    ]);
    expect(writableInjuryEntryKinds({ clinical: false, coachSafe: false })).toEqual([]);
  });

  it("offers the athlete's unlinked injury reports, newest first", () => {
    const inc = (
      id: string,
      over: Partial<{ kind: string; athleteId: string; occurredAt: string }> = {},
    ) => ({
      id,
      kind: "injury",
      athleteId: "ath_a",
      occurredAt: "2026-05-01T10:00:00Z",
      ...over,
    });
    const all = [
      inc("inc_old", { occurredAt: "2026-04-01T10:00:00Z" }),
      inc("inc_new", { occurredAt: "2026-06-01T10:00:00Z" }),
      inc("inc_ill", { kind: "illness" }),
      inc("inc_other", { athleteId: "ath_b" }),
      inc("inc_taken"),
    ];
    expect(
      linkableIncidents(all, "ath_a", [{ incidentId: "inc_taken" }, { incidentId: null }]).map(
        (i) => i.id,
      ),
    ).toEqual(["inc_new", "inc_old"]);
  });
});
