import { describe, expect, it } from "vitest";

import {
  acceptedBirthRange,
  ATHLETE_STATUS_ACTIONS,
  isEligible,
  isMinor,
  buildCareerTimeline,
  checkAthleteStatusChange,
  checkEligibility,
  checkEndEnrollment,
  checkEnrollment,
  checkGuardianRemoval,
  checkTransferCompletion,
  checkTransferRequest,
  checkTransferTransition,
  DEFAULT_COMMUNICATION,
  DEFAULT_DOCUMENT_REQUIREMENTS,
  defaultCarryOver,
  documentAlerts,
  documentStatus,
  effectiveConsents,
  maskDocumentNumber,
  normalizeGuardianOrder,
  parseCsv,
  planTransferCompletion,
  requirementsFor,
  statusAfter,
  transferKind,
  validateAthleteDraft,
  importDisplayIds,
  ATHLETE_IMPORT_TEMPLATE_CSV,
  IMPORT_COLUMNS,
  validateAthleteImport,
  validateCommunicationPrefs,
  validateDocumentDraft,
  eligibilityDimensions,
  worstEligibility,
  type AthleteDraft,
  type AthleteTransfer,
  type Enrollment,
  type GuardianLink,
  type ImportContext,
} from "../index";

const TODAY = "2026-09-23";
const NOW = new Date(`${TODAY}T12:00:00Z`);

const link = (over: Partial<GuardianLink> = {}): GuardianLink => ({
  athleteId: "ath_a",
  userId: "usr_a",
  relationship: "mother",
  isPrimary: true,
  consents: { photo: true, medical: true, transport: true },
  consentLog: {
    photo: { by: null, at: null },
    medical: { by: null, at: null },
    transport: { by: null, at: null },
  },
  order: 1,
  custodyNote: null,
  canPickUp: true,
  communication: DEFAULT_COMMUNICATION,
  ...over,
});

const enrollment = (over: Partial<Enrollment> = {}): Enrollment => ({
  id: "enr_a",
  athleteId: "ath_a",
  teamId: "tea_a",
  seasonId: "sea_a",
  sportKey: "football",
  squadRole: "captain",
  jerseyNumber: 7,
  startedOn: "2026-09-01",
  endedOn: null,
  endReason: null,
  transferId: null,
  attributeSetVersion: 1,
  attributes: { pace: 70 },
  ...over,
});

describe("athlete lifecycle", () => {
  it("allows active → suspended → active, archive from either, rejoin from archived", () => {
    expect(ATHLETE_STATUS_ACTIONS.active).toEqual(["suspend", "archive"]);
    expect(ATHLETE_STATUS_ACTIONS.suspended).toEqual(["reactivate", "archive"]);
    expect(ATHLETE_STATUS_ACTIONS.archived).toEqual(["reactivate"]);
    expect(statusAfter("suspend")).toBe("suspended");
    expect(statusAfter("reactivate")).toBe("active");
    expect(statusAfter("archive")).toBe("archived");
  });
  it("rejects invalid transitions and missing reasons", () => {
    expect(checkAthleteStatusChange("active", "reactivate")).toMatch(/can't be reactivated/);
    expect(checkAthleteStatusChange("archived", "suspend", "x")).toMatch(/can't be suspended/);
    expect(checkAthleteStatusChange("active", "suspend", " ")).toMatch(/reason is required/);
    expect(checkAthleteStatusChange("suspended", "archive", null)).toMatch(/reason/);
    expect(checkAthleteStatusChange("active", "suspend", "Behaviour review")).toBeNull();
    expect(checkAthleteStatusChange("suspended", "reactivate")).toBeNull();
    expect(checkAthleteStatusChange("active", "archive", "x".repeat(201))).toMatch(/200/);
  });
});

describe("guardians & consents", () => {
  it("effective consent is the latest recorded decision; ties go to the primary", () => {
    const sara = link({
      userId: "usr_sara",
      consents: { photo: false, medical: true, transport: true },
    });
    const khalid = link({
      userId: "usr_khalid",
      isPrimary: false,
      order: 2,
      consents: { photo: true, medical: true, transport: false },
    });
    // Nothing recorded → primary wins.
    expect(effectiveConsents([khalid, sara]).photo.granted).toBe(false);
    const later = {
      ...khalid,
      consentLog: {
        ...khalid.consentLog,
        photo: { by: "usr_khalid" as const, at: "2026-09-20T10:00:00Z" },
      },
    };
    const eff = effectiveConsents([sara, later]);
    expect(eff.photo).toEqual({ granted: true, by: "usr_khalid", at: "2026-09-20T10:00:00Z" });
    expect(eff.transport.granted).toBe(true);
    expect(effectiveConsents([]).medical.granted).toBe(false);
  });
  it("renumbers contact order with the primary first", () => {
    const a = link({ userId: "usr_a", isPrimary: false, order: 3 });
    const b = link({ userId: "usr_b", isPrimary: true, order: 2 });
    const c = link({ userId: "usr_c", isPrimary: false, order: 1 });
    expect(normalizeGuardianOrder([a, b, c]).map((l) => [l.userId, l.order, l.isPrimary])).toEqual([
      ["usr_b", 1, true],
      ["usr_c", 2, false],
      ["usr_a", 3, false],
    ]);
    // Moving someone to the front puts them first after the primary, who always stays 1.
    const moved = normalizeGuardianOrder([a, b, c], { userId: "usr_a", toOrder: 1 });
    expect(moved.map((l) => [l.userId, l.order])).toEqual([
      ["usr_b", 1],
      ["usr_a", 2],
      ["usr_c", 3],
    ]);
    // No primary at all → the first becomes primary.
    expect(normalizeGuardianOrder([{ ...a, isPrimary: false }])[0]!.isPrimary).toBe(true);
  });
  it("guards the last guardian of a minor and the membership payer", () => {
    const kid = { firstName: "Adam", dateOfBirth: "2017-04-14" };
    const adult = { firstName: "Zed", dateOfBirth: "2000-01-01" };
    const one = [link({ userId: "usr_a" })];
    const two = [link({ userId: "usr_a" }), link({ userId: "usr_b", isPrimary: false, order: 2 })];
    expect(
      checkGuardianRemoval({
        athlete: kid,
        links: one,
        userId: "usr_a",
        payerUserIds: [],
        now: NOW,
      }),
    ).toMatch(/at least one guardian/);
    expect(
      checkGuardianRemoval({
        athlete: adult,
        links: one,
        userId: "usr_a",
        payerUserIds: [],
        now: NOW,
      }),
    ).toBeNull();
    expect(
      checkGuardianRemoval({
        athlete: kid,
        links: two,
        userId: "usr_b",
        payerUserIds: ["usr_b"],
        now: NOW,
      }),
    ).toMatch(/pays the membership/);
    expect(
      checkGuardianRemoval({
        athlete: kid,
        links: two,
        userId: "usr_b",
        payerUserIds: ["usr_a"],
        now: NOW,
      }),
    ).toBeNull();
    expect(
      checkGuardianRemoval({
        athlete: kid,
        links: two,
        userId: "usr_z",
        payerUserIds: [],
        now: NOW,
      }),
    ).toMatch(/isn't linked/);
  });
  it("validates communication preferences", () => {
    expect(validateCommunicationPrefs({ channels: [], language: "en" })).toMatch(/at least one/);
    expect(validateCommunicationPrefs({ channels: ["sms", "sms"], language: "en" })).toMatch(
      /once/,
    );
    expect(validateCommunicationPrefs({ channels: ["fax" as "sms"], language: "en" })).toMatch(
      /Unknown/,
    );
    expect(validateCommunicationPrefs({ channels: ["whatsapp"], language: "ar" })).toBeNull();
  });
});

describe("documents", () => {
  it("is valid, expiring within 30 days, expired after the date", () => {
    expect(documentStatus({ expiresOn: null }, TODAY)).toBe("valid");
    expect(documentStatus({ expiresOn: "2026-10-24" }, TODAY)).toBe("valid");
    expect(documentStatus({ expiresOn: "2026-10-23" }, TODAY)).toBe("expiring");
    expect(documentStatus({ expiresOn: TODAY }, TODAY)).toBe("expiring");
    expect(documentStatus({ expiresOn: "2026-09-22" }, TODAY)).toBe("expired");
    expect(
      documentAlerts(
        [{ expiresOn: "2026-09-01" }, { expiresOn: "2026-10-01" }, { expiresOn: null }],
        TODAY,
      ),
    ).toEqual({ expiring: 1, expired: 1 });
  });
  it("masks numbers to the last four", () => {
    expect(maskDocumentNumber("A1234 5678")).toBe("•••• 5678");
    expect(maskDocumentNumber("123")).toBe("•••");
    expect(maskDocumentNumber(null)).toBeNull();
  });
  it("validates drafts", () => {
    expect(validateDocumentDraft({ type: "passport", number: "N123456" }, TODAY)).toMatch(/expiry/);
    expect(validateDocumentDraft({ type: "other" }, TODAY)).toMatch(/Name/);
    expect(
      validateDocumentDraft(
        { type: "passport", number: "<script>", expiresOn: "2030-01-01" },
        TODAY,
      ),
    ).toMatch(/letters/);
    expect(
      validateDocumentDraft(
        { type: "medical_form", issuedOn: "2027-01-01", expiresOn: "2028-01-01" },
        TODAY,
      ),
    ).toMatch(/future/);
    expect(
      validateDocumentDraft(
        { type: "medical_form", issuedOn: "2026-01-01", expiresOn: "2025-01-01" },
        TODAY,
      ),
    ).toMatch(/after the issue/);
    expect(validateDocumentDraft({ type: "birth_certificate" }, TODAY)).toBeNull();
    expect(
      validateDocumentDraft(
        { type: "passport", number: "N 1234567", issuedOn: "2024-01-01", expiresOn: "2029-01-01" },
        TODAY,
      ),
    ).toBeNull();
  });
});

describe("eligibility", () => {
  const rule = { cutoff: "2026-12-31", minAge: 8, maxAge: 9 };
  const docs = [
    { id: "doc_p" as const, type: "passport" as const, expiresOn: "2030-01-01" },
    { id: "doc_m" as const, type: "medical_form" as const, expiresOn: "2027-06-01" },
  ];
  const base = {
    dateOfBirth: "2017-04-14",
    ageGroup: "U10",
    ageRule: rule,
    documents: docs,
    requirements: DEFAULT_DOCUMENT_REQUIREMENTS,
    medicalClearance: "valid" as const,
    today: TODAY,
  };
  it("is eligible when age, documents and medical all pass", () => {
    const r = checkEligibility(base);
    expect(r.status).toBe("eligible");
    expect(r.checks.map((c) => c.state)).toEqual(["pass", "pass", "pass"]);
    expect(r.requirements.map((q) => q.documentId)).toEqual(["doc_p", "doc_m"]);
  });
  it("fails on age, missing/expired documents and expired clearance", () => {
    expect(checkEligibility({ ...base, dateOfBirth: "2015-01-01" }).checks[0]).toMatchObject({
      state: "fail",
    });
    const noMedical = checkEligibility({ ...base, documents: [docs[0]!] });
    expect(noMedical.status).toBe("ineligible");
    expect(noMedical.checks[1]!.detail).toMatch(/Medical form missing/);
    const expired = checkEligibility({
      ...base,
      documents: [docs[0]!, { ...docs[1]!, expiresOn: "2026-09-01" }],
    });
    expect(expired.requirements[1]!.state).toBe("expired");
    expect(expired.status).toBe("ineligible");
    expect(checkEligibility({ ...base, medicalClearance: "expired" }).status).toBe("ineligible");
  });
  it("needs action for expiring documents, unknown clearance or a missing age rule", () => {
    expect(
      checkEligibility({ ...base, documents: [{ ...docs[0]!, expiresOn: "2026-10-01" }, docs[1]!] })
        .status,
    ).toBe("action_needed");
    expect(checkEligibility({ ...base, medicalClearance: "unknown" }).status).toBe("action_needed");
    expect(checkEligibility({ ...base, ageRule: null }).checks[0]!.state).toBe("warn");
    expect(checkEligibility({ ...base, ageRule: null, ageGroup: "Open" }).checks[0]!.state).toBe(
      "pass",
    );
  });
  it("prefers the valid document when several satisfy a requirement", () => {
    const r = checkEligibility({
      ...base,
      documents: [{ id: "doc_old", type: "national_id", expiresOn: "2026-01-01" }, ...docs],
    });
    expect(r.requirements[0]).toMatchObject({ documentId: "doc_p", state: "ok" });
  });
  it("scopes requirements and reports the worst status", () => {
    const reqs = [
      ...DEFAULT_DOCUMENT_REQUIREMENTS,
      {
        id: "swim",
        label: "Swim waiver",
        anyOf: ["other" as const],
        sportKeys: ["swimming" as const],
        seasonIds: null,
      },
    ];
    expect(requirementsFor(reqs, { sportKey: "football", seasonId: "sea_a" })).toHaveLength(2);
    expect(requirementsFor(reqs, { sportKey: "swimming", seasonId: "sea_a" })).toHaveLength(3);
    expect(worstEligibility(["eligible", "action_needed"])).toBe("action_needed");
    expect(worstEligibility(["eligible", "ineligible", "action_needed"])).toBe("ineligible");
    expect(worstEligibility([])).toBeNull();
  });
  it("splits eligibility and attention into separate dimensions", () => {
    expect(eligibilityDimensions("eligible")).toEqual({ eligibility: "eligible", attention: null });
    expect(eligibilityDimensions("action_needed")).toEqual({
      eligibility: "partial",
      attention: "action_required",
    });
    expect(eligibilityDimensions("ineligible")).toEqual({
      eligibility: "ineligible",
      attention: "blocked",
    });
    expect(eligibilityDimensions(null)).toEqual({ eligibility: "unknown", attention: null });
  });
});

describe("enrollment rules", () => {
  const team = { id: "tea_a" as const, name: "U10 Boys", status: "active" as const, capacity: 3 };
  const ok = {
    athlete: { firstName: "Adam", status: "active" as const },
    team,
    season: { name: "2026/27", status: "active" as const },
    teamEnrollments: [{ athleteId: "ath_x" as const, jerseyNumber: 7 }],
    athleteEnrollments: [{ teamId: "tea_swim" as const }],
    jerseyNumber: 9,
  };
  it("allows multi-sport and rejects duplicates, taken jerseys, full teams", () => {
    expect(checkEnrollment(ok)).toBeNull();
    expect(checkEnrollment({ ...ok, athleteEnrollments: [{ teamId: "tea_a" }] })).toMatch(
      /already on/,
    );
    expect(checkEnrollment({ ...ok, jerseyNumber: 7 })).toMatch(/#7 is already taken/);
    expect(checkEnrollment({ ...ok, jerseyNumber: 100 })).toMatch(/0–99/);
    expect(
      checkEnrollment({
        ...ok,
        teamEnrollments: [
          { athleteId: "ath_1", jerseyNumber: null },
          { athleteId: "ath_2", jerseyNumber: null },
          { athleteId: "ath_3", jerseyNumber: null },
        ],
      }),
    ).toMatch(/full \(3\/3\)/);
    expect(checkEnrollment({ ...ok, athlete: { firstName: "Adam", status: "archived" } })).toMatch(
      /archived/,
    );
    expect(checkEnrollment({ ...ok, season: { name: "2025/26", status: "closed" } })).toMatch(
      /closed/,
    );
  });
  it("ends enrollments with a reason, never as a hand-made transfer", () => {
    const e = enrollment();
    expect(checkEndEnrollment(e, "2026-09-20", "left")).toBeNull();
    expect(checkEndEnrollment(e, "2026-08-01", "left")).toMatch(/before it started/);
    expect(checkEndEnrollment(e, "2026-09-20", "transfer")).toMatch(/Use a transfer/);
    expect(checkEndEnrollment({ ...e, endedOn: "2026-09-10" }, "2026-09-20", "left")).toMatch(
      /already ended/,
    );
  });
});

describe("transfers", () => {
  const fromTeam = { id: "tea_a" as const, name: "U10 Boys", branchScopeId: "scp_down" as const };
  const toTeam = {
    id: "tea_b" as const,
    name: "U12 Boys",
    sportKey: "football" as const,
    status: "active" as const,
    capacity: 16,
    branchScopeId: "scp_down" as const,
    seasonId: "sea_a" as const,
  };
  const req = {
    athlete: { firstName: "Adam", status: "active" as const },
    from: enrollment(),
    fromTeam,
    toTeam,
    toSeason: { name: "2026/27", status: "active" as const },
    athleteEnrollments: [{ teamId: "tea_a" as const }],
    toTeamCount: 10,
    transfers: [],
    effectiveOn: "2026-10-01",
    reason: "Moving up",
  };
  it("classifies team vs branch moves and their default carry-over", () => {
    expect(transferKind(fromTeam, toTeam)).toBe("team");
    expect(transferKind(fromTeam, { branchScopeId: "scp_marina" })).toBe("branch");
    expect(defaultCarryOver("team").attributes).toBe(true);
    expect(defaultCarryOver("branch").attributes).toBe(false);
  });
  it("validates a request", () => {
    expect(checkTransferRequest(req)).toBeNull();
    expect(checkTransferRequest({ ...req, toTeam: { ...toTeam, id: "tea_a" } })).toMatch(
      /already on/,
    );
    expect(checkTransferRequest({ ...req, toTeam: { ...toTeam, sportKey: "swimming" } })).toMatch(
      /different sport/,
    );
    expect(checkTransferRequest({ ...req, reason: " " })).toMatch(/reason/);
    expect(checkTransferRequest({ ...req, effectiveOn: "2026-08-01" })).toMatch(
      /before the current enrollment/,
    );
    expect(checkTransferRequest({ ...req, toTeamCount: 16 })).toMatch(/full/);
    expect(checkTransferRequest({ ...req, from: enrollment({ endedOn: "2026-09-10" }) })).toMatch(
      /already ended/,
    );
    expect(
      checkTransferRequest({
        ...req,
        transfers: [{ fromEnrollmentId: "enr_a", status: "requested" }],
      }),
    ).toMatch(/already open/);
    expect(
      checkTransferRequest({
        ...req,
        transfers: [{ fromEnrollmentId: "enr_a", status: "rejected" }],
      }),
    ).toBeNull();
  });
  it("moves requested → approved/rejected → completed only", () => {
    expect(checkTransferTransition({ status: "requested" }, "approved")).toBeNull();
    expect(checkTransferTransition({ status: "requested" }, "rejected")).toBeNull();
    expect(checkTransferTransition({ status: "rejected" }, "approved")).toMatch(
      /can't be approved/,
    );
    expect(checkTransferTransition({ status: "completed" }, "rejected")).toMatch(/can't/);
    expect(checkTransferCompletion({ status: "requested", effectiveOn: TODAY }, TODAY)).toMatch(
      /approval/,
    );
    expect(
      checkTransferCompletion({ status: "approved", effectiveOn: "2026-10-01" }, TODAY),
    ).toMatch(/Takes effect/);
    expect(checkTransferCompletion({ status: "approved", effectiveOn: TODAY }, TODAY)).toBeNull();
  });
  it("closes the old enrollment and opens the new one", () => {
    const from = enrollment();
    const { closed, opened } = planTransferCompletion(
      {
        id: "trf_1",
        effectiveOn: "2026-10-01",
        carryOver: { attributes: true, squadRole: false, jerseyNumber: false },
      },
      from,
      toTeam,
      "enr_new",
    );
    expect(closed).toMatchObject({
      id: "enr_a",
      endedOn: "2026-10-01",
      endReason: "transfer",
      transferId: "trf_1",
    });
    expect(opened).toMatchObject({
      id: "enr_new",
      teamId: "tea_b",
      startedOn: "2026-10-01",
      endedOn: null,
      squadRole: "player",
      jerseyNumber: null,
      attributes: { pace: 70 },
      transferId: "trf_1",
    });
    // Branch moves leave per-branch data behind (D1).
    const branch = planTransferCompletion(
      { id: "trf_2", effectiveOn: "2026-10-01", carryOver: defaultCarryOver("branch") },
      from,
      toTeam,
      "enr_b",
    );
    expect(branch.opened.attributes).toEqual({});
    // The source enrollment object is not mutated.
    expect(from.endedOn).toBeNull();
  });
});

describe("career timeline", () => {
  it("merges enrollments, transfers and status changes, newest first", () => {
    const transfer: Pick<
      AthleteTransfer,
      "id" | "kind" | "status" | "effectiveOn" | "reason" | "requestedAt" | "toEnrollmentId"
    > & {
      fromTeamName: string;
      toTeamName: string;
      fromBranchName: string;
      toBranchName: string;
    } = {
      id: "trf_1",
      kind: "team",
      status: "completed",
      effectiveOn: "2026-08-15",
      reason: "Wrong age group",
      requestedAt: "2026-08-10T10:00:00Z",
      toEnrollmentId: "enr_2",
      fromTeamName: "U10 Boys",
      toTeamName: "U12 Girls",
      fromBranchName: "Downtown",
      toBranchName: "Downtown",
    };
    const t = buildCareerTimeline({
      enrollments: [
        {
          id: "enr_0",
          startedOn: "2025-09-01",
          endedOn: "2026-06-30",
          endReason: "season_end",
          transferId: null,
          teamName: "U9 Boys",
          branchName: "Downtown",
          seasonName: "2025/26",
        },
        {
          id: "enr_1",
          startedOn: "2026-07-25",
          endedOn: "2026-08-15",
          endReason: "transfer",
          transferId: "trf_1",
          teamName: "U10 Boys",
          branchName: "Downtown",
          seasonName: "2026/27",
        },
        {
          id: "enr_2",
          startedOn: "2026-08-15",
          endedOn: null,
          endReason: null,
          transferId: "trf_1",
          teamName: "U12 Girls",
          branchName: "Downtown",
          seasonName: "2026/27",
        },
      ],
      transfers: [
        transfer,
        {
          ...transfer,
          id: "trf_2",
          status: "requested",
          requestedAt: "2026-09-20T09:00:00Z",
          effectiveOn: "2027-01-10",
          toTeamName: "Riyadh Squad",
        },
        { ...transfer, id: "trf_3", status: "rejected" },
      ],
      statusChanges: [
        { to: "suspended", action: "suspend", reason: "Kit misuse", at: "2026-09-01T08:00:00Z" },
      ],
      awards: [],
    });
    expect(t.map((e) => [e.on, e.kind])).toEqual([
      ["2026-09-20", "transfer_pending"],
      ["2026-09-01", "status"],
      ["2026-08-15", "transferred"],
      ["2026-07-25", "joined"],
      ["2026-06-30", "left"],
      ["2025-09-01", "joined"],
    ]);
    expect(t[2]!.title).toBe("Moved to U12 Girls");
    expect(t[4]!.detail).toBe("Season ended");
  });
});

describe("CSV import", () => {
  it("parses quotes, escapes, CRLF and blank lines", () => {
    const rows = parseCsv('a,b,c\r\n"x, y","say ""hi""",3\n\n"multi\nline",2,\n');
    expect(rows.map((r) => r.cells)).toEqual([
      ["a", "b", "c"],
      ["x, y", 'say "hi"', "3"],
      ["multi\nline", "2", ""],
    ]);
    expect(rows.map((r) => r.line)).toEqual([1, 2, 4]);
  });
  const ctx: ImportContext = {
    teams: [
      { id: "tea_u10", name: "U10 Boys", capacity: 3, status: "active", enrolled: 1, jerseys: [7] },
      {
        id: "tea_old",
        name: "Old Squad",
        capacity: 9,
        status: "archived",
        enrolled: 0,
        jerseys: [],
      },
    ],
    existing: [{ firstName: "Adam", lastName: "Al Mansoori", dateOfBirth: "2017-04-14" }],
    today: TODAY,
  };
  it("reports per-row errors and typed rows", () => {
    const csv = [
      "First Name,Last Name,Date of birth,Gender,Guardian first name,Guardian email,Team,Jersey,Notes",
      "Omar,Saleh,2017-02-01,M,Rania,rania@example.com,U10 Boys,9,x",
      "Adam,Al Mansoori,2017-04-14,male,Sara,sara@example.com,,,",
      "Lina,Haddad,31/02/2016,female,,,,,",
      "Ali,Khan,2017-05-05,boy,Fadi,not-an-email,tea_old,7,",
      "Omar,Saleh,2017-02-01,male,Rania,rania@example.com,,,",
      "Sami,Aziz,01/03/2017,male,Hind,hind@example.com,U10 Boys,7,",
      "Noor,Aziz,2017-03-01,female,Hind,hind@example.com,U10 Boys,,",
      "Zara,Aziz,2017-03-01,girl,Hind,hind@example.com,U10 Boys,,",
    ].join("\n");
    const r = validateAthleteImport(csv, ctx);
    expect(r.fileErrors).toEqual([]);
    expect(r.ignoredColumns).toEqual(["Notes"]);
    expect(r.total).toBe(8);
    const by = (line: number) => r.rows.find((x) => x.line === line)!;
    expect(by(2).row).toMatchObject({
      firstName: "Omar",
      gender: "male",
      teamId: "tea_u10",
      jerseyNumber: 9,
      // No relationship column: saved as "other", never as a legal guardian.
      guardian: { email: "rania@example.com", lastName: "Saleh", relationship: "other" },
    });
    expect(by(3).errors[0]!.message).toMatch(/already registered/);
    expect(by(4).errors.map((e) => e.field)).toEqual(["date_of_birth"]);
    expect(by(5).errors.map((e) => e.field)).toEqual(["guardian_email", "team"]);
    expect(by(6).errors[0]!.message).toMatch(/Duplicate of line 2/);
    expect(by(7).errors[0]!.message).toMatch(/#7 is already taken/);
    expect(by(8).row?.teamId).toBe("tea_u10");
    // Capacity 3, 1 enrolled + line 2 + line 8 → line 9 is full.
    expect(by(9).errors[0]!.message).toMatch(/full/);
    expect(r.valid).toBe(2);
    expect(r.invalid).toBe(6);
  });
  it("reads the ID column of an export: an existing athlete is refused, a new row leaves it empty", () => {
    const csv = [
      "ID,first_name,last_name,date_of_birth,gender",
      "ath-12,Grown,One,1990-01-01,male",
      "ATH-000099,Grown,Two,1990-01-01,male",
      "TEM-000001,Grown,Three,1990-01-01,male",
      ",Grown,Four,1990-01-01,male",
    ].join("\n");
    const r = validateAthleteImport(csv, { ...ctx, existingDisplayIds: new Set(["ATH-000012"]) });
    expect(importDisplayIds(csv)).toEqual(["ATH-000012", "ATH-000099"]);
    expect(r.ignoredColumns).toEqual([]);
    expect(r.rows[0]!.errors[0]!.message).toMatch(/ATH-000012 is already in the academy/);
    expect(r.rows[1]!.errors[0]!.message).toMatch(/No athlete has the ID ATH-000099/);
    expect(r.rows[2]!.errors[0]!.message).toMatch(/isn't an athlete ID/);
    expect(r.rows[3]!.row).not.toBeNull();
    expect(r.valid).toBe(1);
  });
  it("refuses a file without the required columns, and minors without a guardian", () => {
    expect(validateAthleteImport("name,dob\nA,2017-01-01", ctx).fileErrors[0]).toMatch(
      /Missing columns: first_name, last_name, date_of_birth, gender/,
    );
    expect(validateAthleteImport("", ctx).fileErrors).toEqual(["The file is empty"]);
    const r = validateAthleteImport(
      "first_name,last_name,date_of_birth,gender\nKid,One,2016-01-01,male\nGrown,Up,1990-01-01,female",
      ctx,
    );
    expect(r.rows[0]!.errors[0]!.message).toMatch(/under 18 need a guardian/);
    expect(r.rows[1]!.row?.guardian).toBeNull();
  });
  it("never reads legal authority into a missing or unknown relationship", () => {
    const head =
      "first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_email,relationship";
    const line = (rel: string) => `Kid,One,2016-01-01,male,Rania,rania@example.com,${rel}`;
    const rel = (value: string) => {
      const r = validateAthleteImport(`${head}\n${line(value)}`, ctx).rows[0]!;
      return { relationship: r.row?.guardian?.relationship, warnings: r.warnings };
    };
    expect(rel("")).toEqual({ relationship: "other", warnings: [] });
    expect(rel("Neighbour").relationship).toBe("other");
    expect(rel("Neighbour").warnings[0]!.message).toMatch(/isn't a relationship — saved as other/);
    // Recognised spellings map to stored values; only an explicit one means a legal guardian.
    expect(rel("Legal guardian")).toEqual({ relationship: "guardian", warnings: [] });
    expect(rel("Grandmother").relationship).toBe("grandparent");
    expect(rel("other-relative").relationship).toBe("other_relative");
    expect(rel("Carer").relationship).toBe("carer");
  });
  it("ships a template whose example rows all import cleanly", () => {
    const r = validateAthleteImport(ATHLETE_IMPORT_TEMPLATE_CSV, { ...ctx, existing: [] });
    expect(r.columns).toEqual([...IMPORT_COLUMNS]);
    expect(r.fileErrors).toEqual([]);
    expect(r.rows.flatMap((x) => [...x.errors, ...x.warnings])).toEqual([]);
    expect(r.valid).toBe(r.total);
  });
});

describe("athlete draft (stepped create flow)", () => {
  const draft: AthleteDraft = {
    athlete: { firstName: "Omar", lastName: "Saleh", dateOfBirth: "2017-02-01", gender: "male" },
    guardians: [
      {
        firstName: "Rania",
        lastName: "Saleh",
        email: "rania@example.com",
        relationship: "mother",
        isPrimary: true,
      },
    ],
    documents: [{ type: "birth_certificate" }],
    enrollment: { teamId: "tea_u10", jerseyNumber: 9 },
    membership: { planId: "pln_football_m", payer: 0 },
  };
  it("passes a complete draft", () => {
    expect(validateAthleteDraft("all", draft, TODAY)).toEqual([]);
  });
  it("validates each step independently with field paths", () => {
    const bad: AthleteDraft = {
      athlete: {
        firstName: "",
        lastName: "S4l3h!",
        dateOfBirth: "2030-01-01",
        gender: "x" as "male",
      },
      guardians: [],
      documents: [{ type: "passport" }],
      enrollment: { teamId: "tea_u10", jerseyNumber: 120 },
      membership: { planId: "pln_x", payer: 2 },
    };
    expect(validateAthleteDraft("athlete", bad, TODAY).map((e) => e.field)).toEqual([
      "athlete.firstName",
      "athlete.lastName",
      "athlete.dateOfBirth",
      "athlete.gender",
    ]);
    expect(
      validateAthleteDraft("guardians", { ...draft, guardians: [] }, TODAY)[0]!.message,
    ).toMatch(/under 18/);
    expect(
      validateAthleteDraft(
        "guardians",
        {
          ...draft,
          guardians: [{ firstName: "R", lastName: "S", email: "bad", relationship: "mother" }],
        },
        TODAY,
      )[0]!.field,
    ).toBe("guardians.0.email");
    expect(validateAthleteDraft("documents", bad, TODAY)[0]).toMatchObject({
      field: "documents.0",
    });
    expect(validateAthleteDraft("enrollment", bad, TODAY)[0]!.field).toBe(
      "enrollment.jerseyNumber",
    );
    expect(validateAthleteDraft("membership", bad, TODAY)[0]!.field).toBe("membership.payer");
    expect(
      validateAthleteDraft("membership", { ...draft, enrollment: null }, TODAY)[0]!.message,
    ).toMatch(/needs a team/);
  });
});

describe("acceptedBirthRange", () => {
  it("spans exactly the dates isEligible accepts", () => {
    const rule = { cutoff: "2026-09-01", minAge: 8, maxAge: 9 } as const;
    const { from, to } = acceptedBirthRange(rule);
    expect([from, to]).toEqual(["2016-09-02", "2018-09-01"]);
    const day = (iso: string, d: number) => {
      const x = new Date(`${iso}T00:00:00Z`);
      x.setUTCDate(x.getUTCDate() + d);
      return x.toISOString().slice(0, 10);
    };
    expect(isEligible(from, rule)).toBe(true);
    expect(isEligible(to, rule)).toBe(true);
    expect(isEligible(day(from, -1), rule)).toBe(false);
    expect(isEligible(day(to, 1), rule)).toBe(false);
  });
});

describe("isMinor", () => {
  it("turns 18 on the birthday: the day before is a minor, the day of is not", () => {
    const dob = "2008-06-15" as never;
    expect(isMinor(dob, new Date("2026-06-14T12:00:00Z"))).toBe(true);
    expect(isMinor(dob, new Date("2026-06-15T00:00:00Z"))).toBe(false);
    expect(isMinor(dob, new Date("2026-06-15T23:59:00Z"))).toBe(false);
  });

  it("fails closed: a missing or unreadable date of birth is a minor", () => {
    const now = new Date("2026-06-15T12:00:00Z");
    for (const bad of [undefined, null, "", "not-a-date", "2008-13-45", "0000-00-00"])
      expect(isMinor(bad as never, now), String(bad)).toBe(true);
  });
});

describe("career timeline reasons", () => {
  it("a transfer with no reason reads without a dangling separator", () => {
    const t = buildCareerTimeline({
      enrollments: [],
      statusChanges: [],
      transfers: [
        {
          id: "trf_1" as never,
          kind: "team",
          status: "completed",
          effectiveOn: "2026-01-06" as never,
          reason: "",
          requestedAt: "2026-01-05T10:00:00Z",
          toEnrollmentId: null,
          fromTeamName: "U10",
          toTeamName: "U12",
          fromBranchName: "A",
          toBranchName: "B",
        },
      ],
    } as never);
    expect(t[0]!.detail).toBe("From U10");
  });
});
