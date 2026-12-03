import { describe, expect, it } from "vitest";

import { parseId } from "../../ids";

import {
  acknowledge,
  advanceRtp,
  advanceTimeline,
  authorisationState,
  autonomyFor,
  canDeleteMessage,
  canReadCase,
  canShowInMedia,
  checkMessageThread,
  checkRatio,
  checkSafeguardingTransition,
  checkSignOff,
  checkStaffAssignment,
  checkStageAdvance,
  concernRaisedIntents,
  consentHistory,
  credentialStatus,
  currentConsents,
  currentStage,
  decidePickup,
  DEFAULT_PICKUP_POLICY,
  DEFAULT_RATIO_RULES,
  dslQueue,
  generatePickupCode,
  guardianAccessView,
  guardianCopyBlock,
  hasNoGuardianOnRecord,
  isClearedToPlay,
  isOverdue,
  issuePickupCode,
  PICKUP_CHECK_UNAVAILABLE,
  PICKUP_CODE_NO_LONGER_VALID,
  PICKUP_NOT_ON_LIST,
  cardForScope,
  contactsForDuty,
  hasEmergencyAlert,
  maskPhone,
  medicalAccess,
  mediaBlurList,
  latePickupIntents,
  pickupBlockedIntents,
  pickupCodeState,
  pickupCompletedIntents,
  retainUntil,
  rollCall,
  rtpStatus,
  RTP_STAGES,
  summarizeAccess,
  timelineSteps,
  validateAutonomyPolicy,
  validateBroadcast,
  validateConcern,
  validateIncidentDraft,
  validateMedicalCard,
  validatePickupAuthorisation,
  validateRatioRules,
  type AccessLogEntry,
  type ConsentEntry,
  type EmergencyBroadcast,
  type PickupAuthorisation,
  type RtpPlan,
  type SafeguardingCase,
  type SessionTimeline,
  type StaffCredential,
} from "../../../index";

const NOW = new Date("2026-09-28T16:00:00.000Z"); // a Monday
const iso = (h: number, m = 0) => new Date(Date.UTC(2026, 8, 28, h, m)).toISOString();

const grandpa: PickupAuthorisation = {
  id: "pka_grandpa",
  athleteId: "ath_adam",
  name: "Grandpa Yusuf",
  relationship: "grandparent",
  phone: "+971 50 000 0000",
  photoRef: "photos/pka_grandpa.jpg",
  isGuardian: false,
  validFrom: "2026-01-01",
  validUntil: null,
  days: null,
  addedBy: "usr_sara",
  addedAt: "2026-01-01T08:00:00.000Z",
  revokedAt: null,
};
const mum: PickupAuthorisation = {
  ...grandpa,
  id: "pka_sara",
  name: "Sara",
  relationship: "parent",
  isGuardian: true,
};

describe("pickup", () => {
  it("validates authorisations", () => {
    expect(validatePickupAuthorisation({ ...grandpa, name: " " })).toMatch(/name/);
    expect(validatePickupAuthorisation({ ...grandpa, name: "x".repeat(101) })).toMatch(/name/);
    expect(validatePickupAuthorisation({ ...grandpa, validUntil: "2025-01-01" })).toMatch(/after/);
    expect(validatePickupAuthorisation({ ...grandpa, days: [] })).toMatch(/day/);
    expect(validatePickupAuthorisation(grandpa)).toBeNull();
  });

  it("knows when an authorisation applies", () => {
    expect(authorisationState(grandpa, NOW)).toBe("active");
    expect(authorisationState({ ...grandpa, revokedAt: iso(9) }, NOW)).toBe("revoked");
    expect(authorisationState({ ...grandpa, validUntil: "2026-09-01" }, NOW)).toBe("expired");
    expect(authorisationState({ ...grandpa, validFrom: "2026-10-01" }, NOW)).toBe("scheduled");
    const otherDay = ((NOW.getDay() + 1) % 7) as 0;
    expect(authorisationState({ ...grandpa, days: [otherDay] }, NOW)).toBe("wrong_day");
  });

  it("generates unique, non-trivial 6-digit codes", () => {
    const seq = [0, 0.123456, 0.4242];
    let i = 0;
    const rand = () => seq[i++ % seq.length]!;
    // 000000 is rejected; 123456 is rejected; 424200 is taken.
    expect(generatePickupCode(new Set(), rand)).toBe("424200");
    expect(generatePickupCode(new Set(["424200"]), () => 0.5)).toMatch(/^\d{6}$/);
  });

  it("issues codes that expire and are single-use", () => {
    const c = issuePickupCode({
      athleteId: "ath_adam",
      authorisationId: "pka_grandpa",
      issuedBy: "usr_sara",
      now: NOW,
      ttlMinutes: 60,
      live: new Set(),
      rand: () => 0.31,
    });
    expect(pickupCodeState(c, NOW)).toBe("live");
    expect(pickupCodeState(c, new Date(NOW.getTime() + 61 * 60_000))).toBe("expired");
    expect(pickupCodeState({ ...c, usedAt: iso(17) }, NOW)).toBe("used");
    expect(() =>
      issuePickupCode({
        athleteId: "ath_adam",
        authorisationId: null,
        issuedBy: "usr_sara",
        now: NOW,
        ttlMinutes: 1,
        live: new Set(),
      }),
    ).toThrow();
  });

  it("releases on a valid code and blocks unknown people with an alert", () => {
    const code = issuePickupCode({
      athleteId: "ath_adam",
      authorisationId: "pka_grandpa",
      issuedBy: "usr_sara",
      now: NOW,
      live: new Set(),
      rand: () => 0.31,
    });
    const base = {
      athleteId: "ath_adam" as const,
      authorisations: [grandpa, mum],
      codes: [code],
      linkedGuardians: ["usr_sara"],
      collectingGuardians: ["usr_sara"],
      policy: DEFAULT_PICKUP_POLICY,
      now: NOW,
    };
    const ok = decidePickup({ ...base, presented: { kind: "code", code: code.code } });
    expect(ok.outcome).toBe("released");
    expect(ok.authorisation?.id).toBe("pka_grandpa");
    expect(ok.alert).toBe(false);

    const unknown = decidePickup({
      ...base,
      presented: { kind: "unknown", description: "Man in a red cap" },
    });
    expect(unknown).toMatchObject({ outcome: "blocked", alert: true, method: "unknown" });

    const wrong = decidePickup({ ...base, presented: { kind: "code", code: "999999" } });
    expect(wrong.outcome).toBe("blocked");

    const used = decidePickup({
      ...base,
      codes: [{ ...code, usedAt: iso(15) }],
      presented: { kind: "code", code: code.code },
    });
    expect(used.reason).toMatch(/used/);
  });

  // ACA-2769: a code from someone who is no longer a linked guardian never releases; the answer is
  // one neutral sentence with no person attached.
  it("refuses a code whose issuer is no longer a linked guardian, with no reason and no name", () => {
    const code = issuePickupCode({
      athleteId: "ath_adam",
      authorisationId: "pka_grandpa",
      issuedBy: "usr_sara",
      now: NOW,
      live: new Set(),
      rand: () => 0.31,
    });
    const base = {
      athleteId: "ath_adam" as const,
      authorisations: [grandpa, mum],
      codes: [code],
      collectingGuardians: ["usr_sara"],
      policy: DEFAULT_PICKUP_POLICY,
      now: NOW,
      presented: { kind: "code" as const, code: code.code },
    };
    const removed = decidePickup({ ...base, linkedGuardians: ["usr_khalid"] });
    expect(removed).toMatchObject({
      outcome: "blocked",
      reason: PICKUP_CODE_NO_LONGER_VALID,
      authorisation: null,
      alert: true,
    });
    expect(removed.reason).not.toMatch(/Grandpa|Sara|guardian|removed/i);
    // Cancelled reads the same: the desk never learns why.
    const cancelled = decidePickup({
      ...base,
      linkedGuardians: ["usr_sara"],
      codes: [{ ...code, cancelledAt: iso(15) }],
    });
    expect(cancelled).toMatchObject({ reason: PICKUP_CODE_NO_LONGER_VALID, authorisation: null });
    // The person the code was issued for is suspended (their guardian lost the link).
    const suspended = decidePickup({
      ...base,
      linkedGuardians: ["usr_sara"],
      authorisations: [{ ...grandpa, suspendedAt: iso(15) }, mum],
    });
    expect(suspended).toMatchObject({ reason: PICKUP_CODE_NO_LONGER_VALID, authorisation: null });
    // People couldn't be asked: nothing is released.
    const unknown = decidePickup({ ...base, linkedGuardians: null });
    expect(unknown).toMatchObject({ outcome: "blocked", reason: PICKUP_CHECK_UNAVAILABLE });
    expect(decidePickup({ ...base, linkedGuardians: ["usr_sara"] }).outcome).toBe("released");
  });

  // ACA-2769 d1b: people's canPickUp, read at decision time. A guardian whose pickup is off is
  // never released: not by a code made out to themself, not by a code made out to their row (the
  // caller keeps their row off the list), not from the list. ACA-2769 d1v: nor through someone
  // else: their code for a person they named is refused too (delegating is a path).
  it("never releases a guardian whose pickup is off, by code or from the list", () => {
    const self = issuePickupCode({
      athleteId: "ath_adam",
      authorisationId: null,
      issuedBy: "usr_sara",
      now: NOW,
      live: new Set(),
      rand: () => 0.42,
    });
    const forMum = issuePickupCode({
      athleteId: "ath_adam",
      authorisationId: "pka_sara",
      issuedBy: "usr_khalid",
      now: NOW,
      live: new Set(),
      rand: () => 0.55,
    });
    const forGrandpa = issuePickupCode({
      athleteId: "ath_adam",
      authorisationId: "pka_grandpa",
      issuedBy: "usr_sara",
      now: NOW,
      live: new Set(),
      rand: () => 0.66,
    });
    const off = {
      athleteId: "ath_adam" as const,
      // The caller drops Sara's own row: her pickup is off.
      authorisations: [grandpa],
      codes: [self, forMum, forGrandpa],
      linkedGuardians: ["usr_sara", "usr_khalid"],
      collectingGuardians: ["usr_khalid"],
      policy: DEFAULT_PICKUP_POLICY,
      now: NOW,
    };
    const bySelfCode = decidePickup({ ...off, presented: { kind: "code", code: self.code } });
    expect(bySelfCode).toMatchObject({
      outcome: "blocked",
      reason: PICKUP_CODE_NO_LONGER_VALID,
      authorisation: null,
      alert: true,
    });
    const byNamedCode = decidePickup({ ...off, presented: { kind: "code", code: forMum.code } });
    expect(byNamedCode).toMatchObject({ reason: PICKUP_CODE_NO_LONGER_VALID, authorisation: null });
    expect(byNamedCode.reason).not.toMatch(/Sara|pickup|off|custody/i);
    const fromList = decidePickup({
      ...off,
      presented: { kind: "person", authorisationId: "pka_sara" },
    });
    expect(fromList).toMatchObject({ outcome: "blocked", reason: PICKUP_NOT_ON_LIST });
    // Her code for the grandparent is refused the same neutral way (not cancelled: her pickup can
    // come back on); the same code from a guardian who may collect releases him.
    const byDelegate = decidePickup({ ...off, presented: { kind: "code", code: forGrandpa.code } });
    expect(byDelegate).toMatchObject({
      outcome: "blocked",
      reason: PICKUP_CODE_NO_LONGER_VALID,
      authorisation: null,
    });
    expect(byDelegate.reason).not.toMatch(/Grandpa|Sara|pickup|off/i);
    expect(
      decidePickup({
        ...off,
        codes: [{ ...forGrandpa, issuedBy: "usr_khalid" as never }],
        presented: { kind: "code", code: forGrandpa.code },
      }).outcome,
    ).toBe("released");
    // Pickup on: her own code, her code for the grandparent and her list row release.
    expect(
      decidePickup({
        ...off,
        authorisations: [grandpa, mum],
        collectingGuardians: ["usr_sara", "usr_khalid"],
        presented: { kind: "code", code: forGrandpa.code },
      }).outcome,
    ).toBe("released");
    const on = {
      ...off,
      authorisations: [grandpa, mum],
      collectingGuardians: ["usr_sara", "usr_khalid"],
    };
    expect(decidePickup({ ...on, presented: { kind: "code", code: self.code } }).outcome).toBe(
      "released",
    );
    expect(decidePickup({ ...on, presented: { kind: "code", code: forMum.code } }).outcome).toBe(
      "released",
    );
    expect(
      decidePickup({ ...on, presented: { kind: "person", authorisationId: "pka_sara" } }).outcome,
    ).toBe("released");
    // People couldn't say who may collect: nothing is released.
    expect(
      decidePickup({
        ...on,
        collectingGuardians: null,
        presented: { kind: "code", code: self.code },
      }),
    ).toMatchObject({ outcome: "blocked", reason: PICKUP_CHECK_UNAVAILABLE });
  });

  it("keeps a suspended person off the list, with no name or photo", () => {
    const r = decidePickup({
      athleteId: "ath_adam",
      authorisations: [{ ...grandpa, suspendedAt: iso(15) }, mum],
      codes: [],
      linkedGuardians: ["usr_sara"],
      collectingGuardians: ["usr_sara"],
      policy: { ...DEFAULT_PICKUP_POLICY, requireCodeForNonGuardians: false },
      now: NOW,
      presented: { kind: "person", authorisationId: "pka_grandpa" },
    });
    expect(r).toMatchObject({
      outcome: "blocked",
      reason: PICKUP_NOT_ON_LIST,
      authorisation: null,
    });
    expect(authorisationState({ ...grandpa, suspendedAt: iso(15) }, NOW)).toBe("suspended");
    expect(authorisationState({ ...grandpa, suspendedAt: iso(15), revokedAt: iso(16) }, NOW)).toBe(
      "revoked",
    );
  });

  it("requires a code from non-guardians on the list when the policy says so", () => {
    const base = {
      athleteId: "ath_adam" as const,
      authorisations: [grandpa, mum],
      codes: [],
      linkedGuardians: ["usr_sara"],
      collectingGuardians: ["usr_sara"],
      now: NOW,
    };
    expect(
      decidePickup({
        ...base,
        policy: DEFAULT_PICKUP_POLICY,
        presented: { kind: "person", authorisationId: "pka_grandpa" },
      }).outcome,
    ).toBe("blocked");
    expect(
      decidePickup({
        ...base,
        policy: DEFAULT_PICKUP_POLICY,
        presented: { kind: "person", authorisationId: "pka_sara" },
      }).outcome,
    ).toBe("released");
    expect(
      decidePickup({
        ...base,
        policy: { ...DEFAULT_PICKUP_POLICY, requireCodeForNonGuardians: false },
        presented: { kind: "person", authorisationId: "pka_grandpa" },
      }).outcome,
    ).toBe("released");
  });

  it("emits pickup intents on the notifications contract", () => {
    const done = pickupCompletedIntents({
      athleteId: "ath_adam",
      athleteFirstName: "Omar",
      eventId: "evt_1",
      pickedUpBy: "Grandpa",
      guardianUserIds: ["usr_sara", "usr_khalid"],
      at: iso(17, 4),
      pickupEventId: "pke_1",
    });
    expect(done).toHaveLength(2);
    expect(done[0]).toMatchObject({
      category: "safeguarding",
      kind: "pickup_notice",
      recipientUserId: "usr_sara",
    });
    expect(done[0]!.body).toBe("Omar was picked up by Grandpa at 17:04.");
    const blocked = pickupBlockedIntents({
      athleteId: "ath_adam",
      eventId: null,
      leadUserIds: ["usr_reem"],
      guardianUserIds: ["usr_sara"],
      at: iso(17),
      pickupEventId: "pke_2",
    });
    expect(blocked.map((i) => i.recipientUserId)).toEqual(["usr_reem", "usr_sara"]);
    expect(blocked.every((i) => i.kind === "pickup_blocked")).toBe(true);
    // ACA-3101 s7: no child's name for anyone; the id alone opens the right screen.
    for (const i of blocked) {
      expect(JSON.stringify([i.title, i.body, i.data])).not.toMatch(/Adam/);
      expect(i.data).toMatchObject({ athleteId: "ath_adam", pickupEventId: "pke_2" });
    }
  });
});

describe("latePickupIntents (spec 057 V.45)", () => {
  it("tells each recipient once, with a count and never a child's name", () => {
    const late = latePickupIntents({
      eventId: "evt_1",
      waiting: 2,
      minutes: 15,
      endedAt: iso(17),
      recipientUserIds: ["usr_omar", "usr_reem", "usr_omar"],
      at: iso(17, 15),
    });
    expect(late.map((i) => i.recipientUserId)).toEqual(["usr_omar", "usr_reem"]);
    expect(late[0]).toMatchObject({
      category: "safeguarding",
      kind: "late_pickup",
      athleteId: null,
      dedupeKey: "late_pickup:evt_1:usr_omar",
    });
    expect(late[0]!.body).toBe(
      "2 children are still waiting 15 minutes after the session ended. Check the pickup list.",
    );
    expect(
      latePickupIntents({
        eventId: "evt_1",
        waiting: 0,
        minutes: 15,
        endedAt: iso(17),
        recipientUserIds: ["usr_omar"],
        at: iso(17, 15),
      }),
    ).toEqual([]);
  });
});

describe("session timeline", () => {
  const t: SessionTimeline = { eventId: "evt_1", athleteId: "ath_adam", marks: [] };
  it("moves forward only and may skip", () => {
    const a = advanceTimeline(t, { stage: "arrived", at: iso(15, 50), by: "usr_omar", note: null });
    const b = advanceTimeline(a, { stage: "running", at: iso(16), by: "usr_omar", note: null });
    expect(currentStage(b)).toBe("running");
    expect(checkStageAdvance(b, "checked_in")).toMatch(/Already past/);
    expect(() =>
      advanceTimeline(b, { stage: "arrived", at: iso(16), by: "usr_omar", note: null }),
    ).toThrow();
    expect(timelineSteps(b).map((s) => s.state)).toEqual([
      "done",
      "skipped",
      "current",
      "upcoming",
      "upcoming",
    ]);
  });
  it("can't pick up an athlete who never arrived", () => {
    expect(checkStageAdvance(t, "picked_up")).toMatch(/hasn't arrived/);
  });
});

describe("consent center", () => {
  const e = (
    kind: ConsentEntry["kind"],
    granted: boolean,
    at: string,
    athleteId = "ath_adam",
  ): ConsentEntry => ({
    id: `cns_${kind}_${at}`,
    athleteId: parseId("athlete", athleteId),
    kind,
    granted,
    by: "usr_sara",
    byName: "Sara",
    at,
    note: null,
    textVersion: null,
  });
  const log = [
    e("photo", true, iso(8)),
    e("photo", false, iso(9)),
    e("video", true, iso(8)),
    e("marketing", true, iso(8)),
    e("photo", true, iso(8), "ath_layla"),
  ];

  it("is opt-in and the latest decision wins", () => {
    const c = currentConsents(log, "ath_adam");
    expect(c.photo.granted).toBe(false);
    expect(c.video.granted).toBe(true);
    expect(c.data_sharing).toEqual({
      granted: false,
      at: null,
      byName: null,
      textVersion: null,
      askAgain: false,
      // ACA-2584: every state says who stands behind it; nobody decided yet reads as a person's.
      basis: "person",
      paperForm: null,
      // ACA-2584 r3: nothing waiting for the guardian, and no decision on record to order by.
      pendingPaper: null,
      decisionsThrough: null,
    });
    expect(consentHistory(log, "ath_adam", "photo").map((x) => x.granted)).toEqual([false, true]);
  });

  it("enforces photo consent in media (blur list) and needs marketing consent for marketing", () => {
    expect(canShowInMedia("ath_adam", log, "photo")).toBe(false);
    expect(canShowInMedia("ath_adam", log, "video")).toBe(true);
    expect(canShowInMedia("ath_layla", log, "photo", "marketing")).toBe(false);
    expect(mediaBlurList(["ath_adam", "ath_layla", "ath_x"], log)).toEqual({
      show: ["ath_layla"],
      blur: ["ath_adam", "ath_x"],
    });
  });
});

describe("access log", () => {
  const entry = (over: Partial<AccessLogEntry>): AccessLogEntry => ({
    id: "acc_1",
    athleteId: "ath_adam",
    actorUserId: "usr_omar",
    actorName: "Omar",
    actorRole: "head_coach",
    resource: "profile",
    action: "view",
    at: iso(10),
    reason: "Session",
    eventId: null,
    ...over,
  });
  it("hides safeguarding reads from the family view and summarises by actor", () => {
    const log = [
      entry({}),
      entry({ id: "acc_2", resource: "medical_card", at: iso(11) }),
      entry({ id: "acc_3", resource: "safeguarding_case", actorUserId: "usr_reem" }),
    ];
    expect(guardianAccessView(log, "ath_adam").map((x) => x.id)).toEqual(["acc_2", "acc_1"]);
    const s = summarizeAccess(guardianAccessView(log, "ath_adam"));
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({
      count: 2,
      lastAt: iso(11),
      resources: ["medical_card", "profile"],
    });
  });
});

describe("safeguarding", () => {
  const c = (over: Partial<SafeguardingCase>): SafeguardingCase => ({
    id: "sgc_1",
    reference: "SG-2026-001",
    athleteId: "ath_adam",
    category: "welfare",
    severity: "medium",
    summary: "Arrives hungry most sessions",
    raisedBy: "usr_omar",
    raisedAt: iso(8),
    status: "new",
    assignedTo: null,
    restrictedTo: [],
    notes: [],
    closedAt: null,
    ...over,
  });
  const rota = { dslUserIds: ["usr_reem" as const] };

  it("restricts reading to the DSL rota and named people — not the raiser", () => {
    expect(canReadCase("usr_reem", c({}), rota)).toBe(true);
    expect(canReadCase("usr_omar", c({}), rota)).toBe(false);
    expect(canReadCase("usr_hessa", c({ restrictedTo: ["usr_hessa"] }), rota)).toBe(true);
  });

  it("orders the DSL queue by severity then age, and flags overdue triage", () => {
    const q = dslQueue([
      c({ id: "a", severity: "low", raisedAt: iso(1) }),
      c({ id: "b", severity: "immediate_risk", raisedAt: iso(9) }),
      c({ id: "c", status: "closed" }),
      c({ id: "d", severity: "low", raisedAt: iso(0) }),
    ]);
    expect(q.map((x) => x.id)).toEqual(["b", "d", "a"]);
    expect(isOverdue(c({ severity: "immediate_risk", raisedAt: iso(14) }), NOW)).toBe(true);
    expect(isOverdue(c({ severity: "low", raisedAt: iso(14) }), NOW)).toBe(false);
  });

  it("guards transitions and concerns", () => {
    expect(checkSafeguardingTransition("new", "closed", "x".repeat(20))).toMatch(/can't move/);
    expect(checkSafeguardingTransition("triage", "closed", "short")).toMatch(/outcome/);
    expect(checkSafeguardingTransition("triage", "investigating", "")).toBeNull();
    expect(validateConcern({ summary: "hmm", category: "welfare", severity: "low" })).toMatch(
      /Describe/,
    );
    const intents = concernRaisedIntents({
      caseId: "sgc_1",
      severity: "immediate_risk",
      dslUserIds: ["usr_reem"],
      at: iso(9),
    });
    expect(intents[0]).toMatchObject({
      kind: "concern_raised",
      athleteId: null,
      title: "Urgent safeguarding concern",
    });
    expect(intents[0]!.body).not.toMatch(/Adam/);
  });
});

describe("messaging rules", () => {
  it("copies a guardian when staff message a minor, and refuses when none exists", () => {
    const r = checkMessageThread([
      { userId: "usr_omar", kind: "staff" },
      { userId: "usr_zain", kind: "athlete", age: 15, guardianUserIds: ["usr_nadia"] },
    ]);
    expect(r).toMatchObject({ ok: true, addGuardians: ["usr_nadia"] });
    expect(
      checkMessageThread([
        { userId: "usr_omar", kind: "staff" },
        { userId: "usr_x", kind: "athlete", age: 12, guardianUserIds: [] },
      ]).ok,
    ).toBe(false);
    expect(
      checkMessageThread([
        { userId: "usr_omar", kind: "staff" },
        { userId: "usr_y", kind: "athlete", age: 19 },
      ]).addGuardians,
    ).toEqual([]);
    expect(
      checkMessageThread([
        { userId: "usr_omar", kind: "staff" },
        { userId: "usr_nadia", kind: "guardian" },
        { userId: "usr_zain", kind: "athlete", age: 15, guardianUserIds: ["usr_nadia"] },
      ]).addGuardians,
    ).toEqual([]);
  });
  it("flags a minor with no guardian on record and blocks staff from them (ACA-3649)", () => {
    const staff = { userId: "usr_omar", kind: "staff" as const };
    const orphan = { userId: "usr_x", kind: "athlete" as const, age: 12, guardianUserIds: [] };
    const zain = {
      userId: "usr_zain",
      kind: "athlete" as const,
      age: 15,
      guardianUserIds: ["usr_nadia"],
    };
    expect(hasNoGuardianOnRecord(orphan)).toBe(true);
    // Unknown age or guardians count as a minor with none: fail closed.
    expect(hasNoGuardianOnRecord({ userId: "usr_q", kind: "athlete" })).toBe(true);
    expect(hasNoGuardianOnRecord(zain)).toBe(false);
    expect(hasNoGuardianOnRecord({ userId: "usr_y", kind: "athlete", age: 19 })).toBe(false);
    expect(hasNoGuardianOnRecord(staff)).toBe(false);
    expect(guardianCopyBlock(staff, orphan)).toMatch(/no guardian on record/);
    // A minor viewer with no guardian can't message staff either.
    expect(guardianCopyBlock(orphan, staff)).toMatch(/no guardian on record/);
    expect(guardianCopyBlock(staff, zain)).toBeNull();
    // A member of staff who is the minor's guardian is the copy.
    expect(guardianCopyBlock({ userId: "usr_nadia", kind: "staff" }, zain)).toBeNull();
    // No staff in the pair: the guardian copy doesn't apply (the planner refuses families).
    expect(guardianCopyBlock({ userId: "usr_g", kind: "guardian" }, orphan)).toBeNull();
  });
  it("never lets staff delete and retains minor threads longer", () => {
    expect(canDeleteMessage("staff")).toBe(false);
    expect(canDeleteMessage("guardian")).toBe(true);
    expect(retainUntil("2026-01-01T00:00:00.000Z", true)).toBe("2033-01-01T00:00:00.000Z");
  });
});

describe("staff credentials", () => {
  const cred = (
    kind: StaffCredential["kind"],
    expiresOn: string,
    verified = true,
  ): StaffCredential => ({
    id: `crd_${kind}`,
    staffId: "stf_omar",
    kind,
    issuer: "X",
    referenceLast4: "1234",
    issuedOn: "2024-01-01",
    expiresOn,
    verifiedBy: verified ? "usr_reem" : null,
  });
  it("blocks assignment on an expired, missing or unverified credential", () => {
    const today = "2026-09-28";
    expect(credentialStatus(cred("first_aid", "2026-10-10"), today)).toBe("expiring");
    const ok = checkStaffAssignment(
      [
        cred("background_check", "2027-06-01"),
        cred("licence", "2027-06-01"),
        cred("first_aid", "2026-10-10"),
      ],
      "stf_omar",
      today,
    );
    expect(ok).toMatchObject({ ok: true, verified: true });
    expect(ok.expiring).toHaveLength(1);
    const bad = checkStaffAssignment(
      [cred("background_check", "2026-09-01"), cred("licence", "2027-06-01", false)],
      "stf_omar",
      today,
    );
    expect(bad.ok).toBe(false);
    expect(bad.blocking.map((b) => b.status)).toEqual(["expired", "unverified", "missing"]);
  });
});

describe("ratio guard", () => {
  it("validates rules", () => {
    expect(validateRatioRules(DEFAULT_RATIO_RULES)).toBeNull();
    expect(validateRatioRules(DEFAULT_RATIO_RULES.filter((r) => r.underAge !== null))).toMatch(
      /oldest/,
    );
  });
  it("uses the age group or the youngest athlete and blocks below ratio", () => {
    const u8 = checkRatio({ ageGroup: "U8" }, 1, 6, DEFAULT_RATIO_RULES);
    expect(u8).toMatchObject({
      ok: false,
      blocksStart: true,
      requiredStaff: 2,
      shortBy: 1,
      ratioLabel: "1:8",
    });
    expect(checkRatio({ ageGroup: "U10" }, 2, 20).ok).toBe(true);
    expect(checkRatio({ ageGroup: "U10" }, 2, 21).requiredStaff).toBe(3);
    const kids = [
      { dateOfBirth: "2019-01-01" },
      ...Array.from({ length: 9 }, () => ({ dateOfBirth: "2014-01-01" })),
    ];
    const mixed = checkRatio({ startsAt: NOW.toISOString() }, 1, kids);
    expect(mixed.rule?.id).toBe("rto_u8");
    expect(mixed.ok).toBe(false);
    expect(checkRatio({ ageGroup: "U10" }, 0, 0).ok).toBe(true);
  });
});

describe("medical card access", () => {
  const sessions = [
    {
      eventId: "evt_1" as const,
      startsAt: iso(16),
      endsAt: iso(17),
      onDutyUserIds: ["usr_omar"],
      athleteIds: ["ath_adam"],
    },
  ];
  const base = {
    viewerRoles: ["head_coach" as const],
    isGuardian: false,
    athleteId: "ath_adam",
    sessions,
  };
  it("opens only for the on-duty coach inside the session window", () => {
    expect(
      medicalAccess({ ...base, viewerUserId: "usr_omar", now: new Date(iso(15, 45)) }),
    ).toMatchObject({ allowed: true, basis: "on_duty", eventId: "evt_1" });
    const early = medicalAccess({ ...base, viewerUserId: "usr_omar", now: new Date(iso(14)) });
    expect(early).toMatchObject({ allowed: false, eventId: "evt_1" });
    expect(early.window?.opensAt).toBe(iso(15, 30));
    expect(
      medicalAccess({ ...base, viewerUserId: "usr_omar", now: new Date(iso(17, 31)) }).allowed,
    ).toBe(false);
    expect(
      medicalAccess({ ...base, viewerUserId: "usr_lina", now: new Date(iso(16, 10)) }).allowed,
    ).toBe(false);
    expect(
      medicalAccess({ ...base, viewerUserId: "usr_sara", isGuardian: true, now: new Date(iso(3)) })
        .basis,
    ).toBe("guardian");
  });

  it("D6: the on-duty coach sees emergency information always, the rest only with Medical sharing", () => {
    const inWindow = { ...base, viewerUserId: "usr_omar", now: new Date(iso(15, 45)) };
    const refused = medicalAccess(inWindow);
    expect(refused).toMatchObject({ allowed: true, basis: "on_duty", cardScope: "emergency" });
    expect(medicalAccess({ ...inWindow, medicalSharing: false }).cardScope).toBe("emergency");
    expect(medicalAccess({ ...inWindow, medicalSharing: true })).toMatchObject({
      allowed: true,
      cardScope: "full",
      reason: "On duty for this session",
    });
    // Consent never opens the card outside the window, nor for someone not on duty.
    expect(
      medicalAccess({
        ...base,
        viewerUserId: "usr_omar",
        now: new Date(iso(14)),
        medicalSharing: true,
      }).cardScope,
    ).toBe("none");
    expect(
      medicalAccess({
        ...base,
        viewerUserId: "usr_lina",
        now: new Date(iso(16, 10)),
        medicalSharing: true,
      }).cardScope,
    ).toBe("none");
    // Guardians always see the whole card.
    expect(
      medicalAccess({ ...base, viewerUserId: "usr_sara", isGuardian: true, now: new Date(iso(3)) })
        .cardScope,
    ).toBe("full");
  });

  it("D6: cardForScope keeps allergies and emergency contacts, drops the rest", () => {
    const card = {
      allergies: [{ name: "Peanuts", severity: "anaphylaxis" as const, action: "Pen" }],
      conditions: [{ name: "Asthma", notes: "" }],
      medications: ["Salbutamol"],
      emergencyContacts: [{ name: "Sara", relationship: "Mother", phone: "+97150111222" }],
      bloodType: "O+",
    };
    expect(cardForScope(card, "full")).toEqual(card);
    expect(cardForScope(card, "emergency")).toEqual({
      ...card,
      conditions: [],
      medications: [],
      bloodType: null,
    });
    expect(cardForScope(card, "none")).toBeNull();
  });
  it("ACA-3195: maskPhone keeps the country and area digits and the last two", () => {
    expect(maskPhone("+971 50 123 4511")).toBe("+971 50 ••• ••11");
    expect(maskPhone("+97150111222")).toBe("+97150••••22");
    expect(maskPhone("050 123 4567")).toBe("050 ••• ••67");
    expect(maskPhone("  +44 7700 900123 ")).toBe("+44 770• ••••23");
    // Too short to keep a head and still hide three digits: the last two only.
    expect(maskPhone("1234567")).toBe("•••••67");
    expect(maskPhone("")).toBe("");
    // Never more digits than it was given.
    const raw = "+971 55 765 4336";
    expect(maskPhone(raw).replace(/\D/g, "")).toBe("9715536");
  });
  it("ACA-3195: contactsForDuty adds the masked number and keeps the dialable one", () => {
    const card = {
      bloodType: "O+",
      emergencyContacts: [{ name: "Sara", relationship: "Mother", phone: "+971 50 123 4511" }],
    };
    const out = contactsForDuty(card);
    expect(out).toEqual({
      bloodType: "O+",
      emergencyContacts: [
        {
          name: "Sara",
          relationship: "Mother",
          phone: "+971 50 123 4511",
          phoneMasked: "+971 50 ••• ••11",
        },
      ],
    });
    // The input is not changed.
    expect(card.emergencyContacts[0]).not.toHaveProperty("phoneMasked");
  });
  it("ACA-2151: the medical alert flag reflects the emergency information only", () => {
    const card = (severity: "mild" | "moderate" | "severe" | "anaphylaxis" | null) => ({
      allergies: severity ? [{ name: "Peanuts", severity, action: "Pen" }] : [],
      conditions: [{ name: "Asthma", notes: "" }],
      medications: ["Salbutamol"],
    });
    const plan = { summary: "Seizure plan", steps: ["Call 999"], hospital: null };
    // A condition and medication alone never raise the flag (held back without consent).
    expect(hasEmergencyAlert(card(null), null)).toBe(false);
    expect(hasEmergencyAlert(card("mild"), null)).toBe(false);
    expect(hasEmergencyAlert(card("moderate"), null)).toBe(false);
    expect(hasEmergencyAlert(card("severe"), null)).toBe(true);
    expect(hasEmergencyAlert(card("anaphylaxis"), null)).toBe(true);
    // An emergency plan raises it, with or without a card.
    expect(hasEmergencyAlert(card(null), plan)).toBe(true);
    expect(hasEmergencyAlert(null, plan)).toBe(true);
    expect(hasEmergencyAlert(null, null)).toBe(false);
  });
  it("validates the card", () => {
    expect(validateMedicalCard({ allergies: [], conditions: [], emergencyContacts: [] })).toMatch(
      /emergency contact/,
    );
    expect(
      validateMedicalCard({
        allergies: [{ name: "Peanuts", severity: "anaphylaxis", action: "" }],
        conditions: [],
        emergencyContacts: [{ name: "Sara", relationship: "Mother", phone: "+971501234567" }],
      }),
    ).toMatch(/what to do/);
  });
});

describe("incidents and return to play", () => {
  const draft = {
    athleteId: "ath_adam" as const,
    eventId: null,
    kind: "injury" as const,
    occurredAt: iso(15),
    location: "Pitch 1",
    bodyPart: "Head",
    description: "Collided with another player heading the ball.",
    firstAidGiven: "Ice pack, SCAT5 check",
    suspectedConcussion: true,
    outcome: "Collected by mother",
  };
  it("validates drafts and sign-off", () => {
    expect(validateIncidentDraft(draft, NOW)).toBeNull();
    expect(validateIncidentDraft({ ...draft, bodyPart: null }, NOW)).toMatch(/body/);
    expect(validateIncidentDraft({ ...draft, occurredAt: iso(20) }, NOW)).toMatch(/future/);
    expect(
      checkSignOff(
        { status: "awaiting_sign_off" },
        { isGuardian: false, agreed: true, comment: null },
      ),
    ).toMatch(/guardian/);
    expect(
      checkSignOff(
        { status: "awaiting_sign_off" },
        { isGuardian: true, agreed: false, comment: "" },
      ),
    ).toMatch(/not right/);
    expect(
      checkSignOff({ status: "signed_off" }, { isGuardian: true, agreed: true, comment: null }),
    ).toMatch(/already/);
  });
  it("walks the concussion protocol: 24h per stage and clearance before contact", () => {
    let plan: RtpPlan = {
      incidentId: "inc_1",
      athleteId: "ath_adam",
      startedAt: "2026-09-01T10:00:00.000Z",
      completed: [],
      medicalClearance: null,
    };
    expect(rtpStatus(plan, new Date("2026-09-01T20:00:00.000Z")).canAdvance).toBe(false);
    let t = new Date("2026-09-02T11:00:00.000Z");
    for (let i = 0; i < 5; i++) {
      plan = advanceRtp(plan, "usr_lina", t);
      t = new Date(t.getTime() + 25 * 3_600_000);
    }
    const s = rtpStatus(plan, t);
    expect(s.current).toBe("full_contact");
    expect(s.blockedReason).toMatch(/clearance/);
    plan = {
      ...plan,
      medicalClearance: { by: "Dr. Aziz", at: t.toISOString(), reference: "CLR-1" },
    };
    plan = advanceRtp(plan, "usr_lina", t);
    expect(isClearedToPlay([plan], "ath_adam")).toBe(false);
    plan = advanceRtp(plan, "usr_lina", new Date(t.getTime() + 25 * 3_600_000));
    expect(plan.completed).toHaveLength(RTP_STAGES.length);
    expect(isClearedToPlay([plan], "ath_adam")).toBe(true);
  });
});

describe("emergency broadcast", () => {
  const b: EmergencyBroadcast = {
    id: "emb_1",
    kind: "lightning",
    title: "Lightning — sessions paused",
    message: "Everyone indoors now.",
    eventIds: ["evt_1"],
    sentBy: "usr_reem",
    sentByName: "Reem",
    sentAt: iso(16),
    recipients: [
      { userId: "usr_sara", name: "Sara", role: "guardian", athleteIds: ["ath_adam"], ack: null },
      { userId: "usr_nadia", name: "Nadia", role: "guardian", athleteIds: ["ath_zain"], ack: null },
    ],
    closedAt: null,
  };
  it("tracks acknowledgements in the roll-call", () => {
    expect(rollCall(b)).toMatchObject({ total: 2, acknowledged: 0, rate: 0 });
    const after = acknowledge(b, "usr_sara", "safe", iso(16, 2));
    expect(rollCall(after)).toMatchObject({ acknowledged: 1, needHelp: 0, rate: 0.5 });
    expect(rollCall(acknowledge(after, "usr_nadia", "need_help", iso(16, 3))).needHelp).toBe(1);
    expect(() => acknowledge(b, "usr_x", "safe", iso(16))).toThrow();
    expect(
      validateBroadcast({ title: "Lightning", message: "Indoors now please", recipientCount: 0 }),
    ).toMatch(/Nobody/);
  });
});

describe("graduated autonomy", () => {
  it("defaults to guardian-managed under 13, progress 13–15, self RSVP 16+", () => {
    expect(autonomyFor("2016-01-01", undefined, NOW).level).toBe("guardian_managed");
    expect(autonomyFor("2012-01-01", undefined, NOW)).toMatchObject({
      level: "sees_progress",
      selfRsvp: false,
      seeOwnProgress: true,
    });
    expect(autonomyFor("2010-01-01", undefined, NOW).selfRsvp).toBe(true);
  });
  it("is configurable per region but only grows with age", () => {
    const ksa = {
      region: "SA",
      bands: [
        { fromAge: 0, level: "guardian_managed" as const },
        { fromAge: 15, level: "sees_progress" as const },
        { fromAge: 18, level: "self_rsvp" as const },
      ],
    };
    expect(validateAutonomyPolicy(ksa)).toBeNull();
    expect(autonomyFor("2010-01-01", ksa, NOW).level).toBe("sees_progress");
    expect(
      validateAutonomyPolicy({
        region: "X",
        bands: [
          { fromAge: 0, level: "self_rsvp" },
          { fromAge: 10, level: "guardian_managed" },
        ],
      }),
    ).toMatch(/grow/);
  });
});
