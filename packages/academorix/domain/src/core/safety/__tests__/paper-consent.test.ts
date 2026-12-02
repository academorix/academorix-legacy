import { describe, expect, it } from "vitest";

import {
  ADULT_CONSENT_AGE,
  CONSENT_CENTER_KINDS,
  GUARDIAN_ANSWER_ENDS_AT_ADULT_KINDS,
  adultCountedEntries,
  legacyRecordedAfterAdult,
  SELF_DECIDED_CONSENT_KINDS,
  canShowInMedia,
  countedDecisions,
  guardianDecides,
  confirmsPaper,
  consentInForce,
  consentInForceWindow,
  consentStanding,
  currentConsents,
  includesValue,
  isConsentCenterKind,
  isPaperFormKind,
  PAPER_FORM_KINDS,
  PHOTO_CONSENT_TEXT_VERSION,
  type ConsentCenterKind,
  type ConsentEntry,
  type PaperFormRef,
  type UnattributedInput,
  type UnversionedPhotoPolicy,
  ownLatestDecision,
  pendingPaperDecision,
  standingDecision,
  supersededGuardianDecision,
  UNCONFIRMED_KEPT_KINDS,
  unconfirmedLapses,
} from "../consent";

/*
 * ACA-2584 (CTO ruling, FIG-88): staff never record a consent as if the guardian gave it. A signed
 * paper form on file is its own state ("Paper form on file"), counted apart from the guardian's
 * own yes; the guardian confirms it (it becomes theirs) or withdraws it.
 */

const ath = "ath_adam";
const form: PaperFormRef = {
  id: "cpf_1",
  source: "upload",
  formTemplateId: "dtp_1",
  formVersion: 3,
  hasFile: true,
  attestedByName: "Dana Desk",
  attestedAt: "2026-11-28T09:00:00.000Z",
};

const entry = (over: Partial<ConsentEntry>): ConsentEntry => ({
  id: `cns_${Math.random()}`,
  athleteId: ath,
  kind: "photo",
  granted: true,
  by: "usr_staff",
  byName: "Dana Desk",
  at: "2026-11-28T09:00:00.000Z",
  note: null,
  textVersion: null,
  ...over,
});

const by = (e: ConsentEntry) => e.by;

const paper = (over: Partial<ConsentEntry> = {}) =>
  entry({ basis: "paper", paperForm: form, ...over });
const legacy = (over: Partial<ConsentEntry> = {}) =>
  entry({
    basis: "paper_legacy",
    paperForm: {
      ...form,
      source: "legacy_people_link",
      formTemplateId: null,
      formVersion: null,
      hasFile: false,
    },
    ...over,
  });

describe("paper form kinds", () => {
  it("are photo, the two medical kinds and transport only", () => {
    expect(PAPER_FORM_KINDS).toEqual([
      "photo",
      "medical_sharing",
      "emergency_treatment",
      "transport",
    ]);
  });

  it("never marketing, AI or any other kind", () => {
    for (const k of [
      "marketing",
      "ai",
      "video",
      "video_analysis",
      "data_sharing",
      "leaderboard_name",
      "skills_challenges",
      "unknown",
    ])
      expect(isPaperFormKind(k), k).toBe(false);
  });
});

describe("a paper form on file", () => {
  it("counts for the feature, is not asked again by the photo policy and says it is paper", () => {
    const c = currentConsents([paper()], ath).photo;
    expect(c).toMatchObject({ granted: true, basis: "paper", askAgain: false, paperForm: form });
    expect(consentInForce("photo", c)).toBe(true);
    expect(canShowInMedia(ath, [paper()], "photo")).toBe(true);
  });

  it("is reported apart from the guardian's own yes", () => {
    const now = new Date("2026-11-28T10:00:00.000Z");
    const onPaper = currentConsents([paper({ kind: "transport" })], ath).transport;
    expect(consentStanding("transport", onPaper, now)).toBe("paper");
    const own = currentConsents(
      [entry({ kind: "transport", by: "usr_parent", basis: "person" })],
      ath,
    ).transport;
    expect(consentStanding("transport", own, now)).toBe("given");
    expect(consentStanding("transport", currentConsents([], ath).transport, now)).toBe("not_given");
  });

  it("is replaced by the guardian's confirmation, which is their own decision", () => {
    const confirmed = entry({
      by: "usr_parent",
      byName: "Sara Parent",
      at: "2026-11-29T09:00:00.000Z",
      textVersion: PHOTO_CONSENT_TEXT_VERSION,
      basis: "person",
    });
    const c = currentConsents([paper(), confirmed], ath).photo;
    expect(c).toMatchObject({
      granted: true,
      basis: "person",
      byName: "Sara Parent",
      paperForm: null,
    });
    expect(consentStanding("photo", c)).toBe("given");
  });

  it("is withdrawn at once by the guardian's no", () => {
    const no = entry({
      granted: false,
      by: "usr_parent",
      at: "2026-11-29T09:00:00.000Z",
      basis: "person",
    });
    const c = currentConsents([paper(), no], ath).photo;
    expect(c.granted).toBe(false);
    expect(consentInForce("photo", c)).toBe(false);
    expect(canShowInMedia(ath, [paper(), no], "photo")).toBe(false);
  });

  it("needs the guardian's yes recorded even though the latest answer is already yes", () => {
    expect(confirmsPaper(paper())).toBe(true);
    expect(confirmsPaper(legacy())).toBe(true);
    expect(confirmsPaper(entry({ basis: "person" }))).toBe(false);
    expect(confirmsPaper(entry({}))).toBe(false);
    expect(confirmsPaper(paper({ granted: false }))).toBe(false);
    expect(confirmsPaper(null)).toBe(false);
  });
});

describe("a legacy staff-recorded yes (no form attached)", () => {
  const now = new Date("2026-12-10T00:00:00.000Z");

  it("photo is read like a guardian's unversioned yes: asked again, then off after the grace", () => {
    const opened = { reask: true, openedAt: "2026-11-28T00:00:00.000Z" };
    const inside = currentConsents([legacy()], ath, { unversionedPhoto: opened, now }).photo;
    expect(inside).toMatchObject({ basis: "paper_legacy", askAgain: true });
    expect(consentInForce("photo", inside, now)).toBe(true);
    expect(consentStanding("photo", inside, now)).toBe("paper_legacy");
    const later = new Date("2027-01-30T00:00:00.000Z");
    const after = currentConsents([legacy()], ath, { unversionedPhoto: opened, now: later }).photo;
    expect(consentInForce("photo", after, later)).toBe(false);
    expect(consentStanding("photo", after, later)).toBe("not_given");
  });

  it("an unversioned kind stays on file, flagged as legacy until the guardian answers", () => {
    const c = currentConsents([legacy({ kind: "emergency_treatment" })], ath).emergency_treatment;
    expect(c.basis).toBe("paper_legacy");
    expect(consentStanding("emergency_treatment", c, now)).toBe("paper_legacy");
  });

  it("a legacy no stays a no", () => {
    const c = currentConsents([legacy({ kind: "transport", granted: false })], ath).transport;
    expect(consentStanding("transport", c, now)).toBe("not_given");
  });
});

describe("a legacy staff yes never outranks the family (hand-over)", () => {
  const t1 = "2026-03-01T09:00:00.000Z";
  const t2 = "2026-05-01T09:00:00.000Z";
  const t3 = "2026-07-01T09:00:00.000Z";

  it("a guardian's own no at t1 and a later desk yes at t2: the answer is no", () => {
    const own = entry({
      kind: "transport",
      granted: false,
      by: "usr_mum",
      at: t1,
      basis: "person",
    });
    const desk = legacy({ kind: "transport", granted: true, at: t2 });
    const c = currentConsents([own, desk], ath).transport;
    expect(c).toMatchObject({ granted: false, at: t1, basis: "person" });
  });

  it("a guardian's own yes and a later desk yes: the guardian's yes stands, never the desk's", () => {
    const own = entry({ kind: "transport", granted: true, by: "usr_mum", at: t1, basis: "person" });
    const desk = legacy({ kind: "transport", granted: true, at: t3 });
    const c = currentConsents([desk, own], ath).transport;
    expect(c).toMatchObject({ granted: true, at: t1, basis: "person", paperForm: null });
  });

  it("two guardians: one said no, the other link has a later desk yes: the answer is no", () => {
    const mumNo = entry({ kind: "photo", granted: false, by: "usr_mum", at: t1, basis: "person" });
    const dadDesk = legacy({ kind: "photo", granted: true, by: "usr_staff", at: t3 });
    expect(currentConsents([mumNo, dadDesk], ath).photo.granted).toBe(false);
  });

  it("a legacy no on one link and a later legacy yes on another: the answer is no", () => {
    const no = legacy({ kind: "emergency_treatment", granted: false, at: t1 });
    const yes = legacy({ kind: "emergency_treatment", granted: true, at: t2 });
    expect(currentConsents([no, yes], ath).emergency_treatment.granted).toBe(false);
  });

  it("a desk yes alone stands as a legacy paper record; a later guardian answer replaces it", () => {
    const desk = legacy({ kind: "transport", granted: true, at: t1 });
    expect(standingDecision([desk], by)).toBe(desk);
    const withdraw = entry({ kind: "transport", granted: false, at: t2, basis: "person" });
    expect(standingDecision([desk, withdraw], by)).toBe(withdraw);
  });

  it("a paper form received after a guardian's own no never stands over it (R1, R2)", () => {
    const own = entry({ kind: "photo", granted: false, at: t1, basis: "person" });
    const p = paper({ at: t2 });
    expect(standingDecision([own, p], by)).toBe(own);
    expect(pendingPaperDecision([own, p], by)).toBe(p);
  });
});

describe("CTO rules R1-R4 (ACA-2584, binding)", () => {
  const t1 = "2026-11-01T09:00:00.000Z";
  const t2 = "2026-11-10T09:00:00.000Z";
  const t3 = "2026-11-20T09:00:00.000Z";
  const t4 = "2026-11-25T09:00:00.000Z";
  const mumNo = entry({ granted: false, by: "usr_mum", byName: "Mona", at: t1, basis: "person" });

  it("R1: a desk yes after the guardian's own no stays no, whatever the dates", () => {
    const deskLegacy = legacy({ at: t2 });
    const deskPaper = paper({ at: t3 });
    for (const later of [deskLegacy, deskPaper]) {
      const c = currentConsents([mumNo, later], ath).photo;
      expect(c).toMatchObject({ granted: false, at: t1, basis: "person" });
      expect(canShowInMedia(ath, [mumNo, later])).toBe(false);
    }
    // A paper form from BEFORE the no is withdrawn by it, and is not waiting for anyone.
    const before = paper({ at: "2026-10-01T09:00:00.000Z" });
    expect(currentConsents([before, mumNo], ath).photo).toMatchObject({
      granted: false,
      pendingPaper: null,
    });
  });

  it("R2: paper after a withdrawal is received and waiting, not a yes; the guardian's confirm makes it a yes", () => {
    const kind = "emergency_treatment";
    const mumYes = entry({ kind, by: "usr_mum", at: t1, basis: "person" });
    const withdrawal = entry({ kind, granted: false, by: "usr_mum", at: t2, basis: "person" });
    const p = paper({ kind, at: t3 });
    const events = [mumYes, withdrawal, p];
    const pending = currentConsents(events, ath).emergency_treatment;
    expect(pending).toMatchObject({ granted: false, basis: "person", pendingPaper: form });
    expect(consentInForce("emergency_treatment", pending)).toBe(false);
    expect(consentStanding("emergency_treatment", pending)).toBe("not_given");
    const confirm = entry({
      kind: "emergency_treatment",
      by: "usr_mum",
      byName: "Mona",
      at: t4,
      basis: "person",
    });
    const after = currentConsents([...events, confirm], ath).emergency_treatment;
    expect(after).toMatchObject({
      granted: true,
      basis: "person",
      byName: "Mona",
      pendingPaper: null,
    });
    expect(consentStanding("emergency_treatment", after)).toBe("given");
  });

  it("R3: guardian B's yes after guardian A's no stays no; only A lifts it", () => {
    const dadYes = entry({ by: "usr_dad", byName: "Dad", at: t2, basis: "person" });
    expect(currentConsents([mumNo, dadYes], ath).photo).toMatchObject({
      granted: false,
      byName: "Mona",
    });
    expect(canShowInMedia(ath, [mumNo, dadYes])).toBe(false);
    // In either order of arrival.
    expect(currentConsents([dadYes, mumNo], ath).photo.granted).toBe(false);
    // A legacy or paper yes on top changes nothing.
    expect(currentConsents([mumNo, dadYes, legacy({ at: t3 })], ath).photo.granted).toBe(false);
    // Once A says yes themself, every guardian who answered says yes.
    const mumYes = entry({ by: "usr_mum", at: t3, basis: "person" });
    expect(currentConsents([mumNo, dadYes, mumYes], ath).photo.granted).toBe(true);
    // And B's own later no wins again.
    const dadNo = entry({ granted: false, by: "usr_dad", at: t4, basis: "person" });
    expect(currentConsents([mumNo, dadYes, mumYes, dadNo], ath).photo.granted).toBe(false);
  });

  it("R3: a person's answer is compared with their own latest, never another guardian's", () => {
    const dadYes = entry({ by: "usr_dad", at: t2, basis: "person" });
    expect(ownLatestDecision([mumNo, dadYes], "usr_dad", by)).toBe(dadYes);
    expect(ownLatestDecision([mumNo, dadYes], "usr_gran", by)).toBeNull();
    expect(ownLatestDecision([mumNo, paper({ by: "usr_mum", at: t3 })], "usr_mum", by)).toBe(mumNo);
  });

  it("R4: an unattributed legacy tick is 'not confirmed' and never counted", () => {
    const tick = legacy({
      kind: "transport",
      paperForm: {
        ...form,
        source: "legacy_people_link",
        formTemplateId: null,
        formVersion: null,
        hasFile: false,
        unattributed: true,
      },
    });
    // Inside its grace (R4 ruling of 28 Nov: from its attestation when no hand-over time is kept).
    const now = new Date("2026-12-01T00:00:00.000Z");
    const c = currentConsents([tick], ath, { now }).transport;
    expect(c.basis).toBe("paper_legacy");
    expect(consentStanding("transport", c, now)).toBe("unconfirmed");
    expect(
      consentStanding(
        "transport",
        currentConsents([legacy({ kind: "transport" })], ath, { now }).transport,
        now,
      ),
    ).toBe("paper_legacy");
  });

  it("orders announcements by the latest decision on record, not the standing one's time", () => {
    const c = currentConsents([mumNo, legacy({ at: t3 })], ath).photo;
    expect(c.at).toBe(t1);
    expect(c.decisionsThrough).toBe(t3);
  });
});

describe("the in-force window consumers keep (people's mirror, the snapshot)", () => {
  const policy = { reask: true, openedAt: "2026-11-28T00:00:00.000Z" };
  const inside = new Date("2026-12-10T00:00:00.000Z");
  const after = new Date("2027-01-30T00:00:00.000Z");

  it("an unversioned or legacy photo yes counts until its grace ends, then not at all", () => {
    for (const e of [legacy(), entry({ basis: "person" })]) {
      const s = currentConsents([e], ath, { unversionedPhoto: policy, now: inside }).photo;
      expect(consentInForceWindow("photo", s, inside)).toEqual({
        inForce: true,
        inForceUntil: "2026-12-28T00:00:00.000Z",
      });
      const late = currentConsents([e], ath, { unversionedPhoto: policy, now: after }).photo;
      expect(consentInForceWindow("photo", late, after)).toEqual({
        inForce: false,
        inForceUntil: null,
      });
    }
  });

  it("a photo yes to the current words, or with the re-ask off, has no end", () => {
    const current = entry({ basis: "person", textVersion: PHOTO_CONSENT_TEXT_VERSION });
    const s = currentConsents([current], ath, { unversionedPhoto: policy, now: after }).photo;
    expect(consentInForceWindow("photo", s, after)).toEqual({ inForce: true, inForceUntil: null });
    const off = currentConsents([legacy()], ath, {
      unversionedPhoto: { reask: false, openedAt: null },
      now: after,
    }).photo;
    expect(consentInForceWindow("photo", off, after)).toEqual({
      inForce: true,
      inForceUntil: null,
    });
  });

  it("a no is never in force", () => {
    const s = currentConsents([entry({ granted: false })], ath).photo;
    expect(consentInForceWindow("photo", s)).toEqual({ inForce: false, inForceUntil: null });
  });
});

describe("R4 ruling (CTO, FIG-88, 28 Nov): unattributed legacy ticks lapse after the grace", () => {
  const filedAt = "2026-11-28T00:00:00.000Z";
  const graceEnd = "2026-12-28T00:00:00.000Z";
  const inside = new Date("2026-12-10T00:00:00.000Z");
  const after = new Date("2027-01-30T00:00:00.000Z");
  const off: UnversionedPhotoPolicy = { reask: false, openedAt: null };
  const tick = (kind: ConsentEntry["kind"]) =>
    legacy({
      kind,
      // The original tick, months before the hand-over: the grace runs from the hand-over.
      at: "2026-03-01T09:00:00.000Z",
      paperForm: {
        ...form,
        source: "legacy_people_link",
        formTemplateId: null,
        formVersion: null,
        hasFile: false,
        attestedAt: "2026-03-01T09:00:00.000Z",
        unattributed: true,
        filedAt,
      },
    });
  const read = (kind: ConsentEntry["kind"], now: Date, events = [tick(kind)], policy = off) =>
    currentConsents(events, ath, { unversionedPhoto: policy, now })[kind];

  it("only emergency treatment and medical sharing are kept unconfirmed; every other kind lapses", () => {
    // R6 (CTO ruling, 28 Nov): medical sharing is protective, like emergency treatment.
    expect(UNCONFIRMED_KEPT_KINDS).toEqual(["emergency_treatment", "medical_sharing"]);
    const s: UnattributedInput = { basis: "paper_legacy", paperForm: { unattributed: true } };
    const lapsing: ConsentCenterKind[] = ["photo", "transport", "video", "marketing", "ai"];
    for (const k of lapsing) expect(unconfirmedLapses(k, s), k).toBe(true);
    expect(unconfirmedLapses("emergency_treatment", s)).toBe(false);
    expect(unconfirmedLapses("medical_sharing", s)).toBe(false);
    // An attributed legacy record, paper and a person's own yes are not unattributed ticks.
    expect(unconfirmedLapses("transport", { basis: "paper_legacy", paperForm: {} })).toBe(false);
    expect(
      unconfirmedLapses("transport", { basis: "paper", paperForm: { unattributed: true } }),
    ).toBe(false);
    expect(unconfirmedLapses("transport", { basis: "person" })).toBe(false);
  });

  it("transport, with the re-ask OFF, counts through the grace from the hand-over, then not", () => {
    const s = read("transport", inside);
    expect(s.graceUntil).toBe(graceEnd);
    expect(consentInForce("transport", s, inside)).toBe(true);
    expect(consentInForceWindow("transport", s, inside)).toEqual({
      inForce: true,
      inForceUntil: graceEnd,
    });
    expect(consentStanding("transport", s, inside)).toBe("unconfirmed");
    const late = read("transport", after);
    expect(consentInForce("transport", late, after)).toBe(false);
    expect(consentInForceWindow("transport", late, after)).toEqual({
      inForce: false,
      inForceUntil: null,
    });
    expect(consentStanding("transport", late, after)).toBe("not_given");
    // The record stays: still the tick, still waiting for a guardian to confirm.
    expect(late).toMatchObject({ granted: true, basis: "paper_legacy" });
    expect(late.paperForm?.unattributed).toBe(true);
  });

  it("photo, with the re-ask OFF, lapses at the grace end too (no longer 'indefinitely')", () => {
    const s = read("photo", inside);
    expect(consentInForceWindow("photo", s, inside)).toEqual({
      inForce: true,
      inForceUntil: graceEnd,
    });
    const late = read("photo", after);
    expect(consentInForce("photo", late, after)).toBe(false);
    expect(consentStanding("photo", late, after)).toBe("not_given");
  });

  it("photo, with the re-ask ON, ends at the earlier of the photo grace and its own", () => {
    const early = { reask: true, openedAt: "2026-11-01T00:00:00.000Z" };
    const s = read("photo", inside, [tick("photo")], early);
    expect(s.graceUntil).toBe("2026-12-01T00:00:00.000Z");
    expect(consentInForce("photo", s, inside)).toBe(false);
    const late = { reask: true, openedAt: "2026-12-20T00:00:00.000Z" };
    expect(read("photo", inside, [tick("photo")], late).graceUntil).toBe(graceEnd);
  });

  it("R6: medical sharing does not lapse, with the photo re-ask on or off: still 'not confirmed'", () => {
    const years = new Date("2029-01-01T00:00:00.000Z");
    const on: UnversionedPhotoPolicy = { reask: true, openedAt: "2026-11-01T00:00:00.000Z" };
    for (const policy of [off, on]) {
      const s = read("medical_sharing", years, [tick("medical_sharing")], policy);
      expect(s.graceUntil ?? null).toBeNull();
      expect(consentInForce("medical_sharing", s, years)).toBe(true);
      expect(consentInForceWindow("medical_sharing", s, years)).toEqual({
        inForce: true,
        inForceUntil: null,
      });
      // Still shown apart and never counted in coverage: guardians keep being asked to confirm.
      expect(consentStanding("medical_sharing", s, years)).toBe("unconfirmed");
      expect(s).toMatchObject({ granted: true, basis: "paper_legacy" });
      expect(s.paperForm?.unattributed).toBe(true);
      // Photo and transport ticks in the same academy still lapse after their grace.
      expect(consentInForce("photo", read("photo", years, [tick("photo")], policy), years)).toBe(
        false,
      );
      expect(
        consentInForce("transport", read("transport", years, [tick("transport")], policy), years),
      ).toBe(false);
    }
  });

  it("emergency treatment does not lapse: still 'not confirmed', still in force", () => {
    const years = new Date("2029-01-01T00:00:00.000Z");
    const s = read("emergency_treatment", years);
    expect(s.graceUntil ?? null).toBeNull();
    expect(consentInForce("emergency_treatment", s, years)).toBe(true);
    expect(consentInForceWindow("emergency_treatment", s, years)).toEqual({
      inForce: true,
      inForceUntil: null,
    });
    expect(consentStanding("emergency_treatment", s, years)).toBe("unconfirmed");
  });

  it("a guardian's confirmation after the lapse turns it back on, as their own yes", () => {
    const kinds: ConsentCenterKind[] = ["transport", "photo"];
    for (const kind of kinds) {
      const confirm = entry({
        kind,
        by: "usr_mum",
        byName: "Mona",
        at: "2027-01-31T09:00:00.000Z",
        basis: "person",
        textVersion: kind === "photo" ? PHOTO_CONSENT_TEXT_VERSION : null,
      });
      const later = new Date("2027-02-01T00:00:00.000Z");
      const s = read(kind, later, [tick(kind), confirm]);
      expect(s).toMatchObject({ granted: true, basis: "person", paperForm: null });
      expect(consentInForce(kind, s, later)).toBe(true);
      expect(consentInForceWindow(kind, s, later)).toEqual({ inForce: true, inForceUntil: null });
      expect(consentStanding(kind, s, later)).toBe("given");
    }
  });

  it("a record without a hand-over time is measured from its attestation (never longer)", () => {
    const old = legacy({
      kind: "transport",
      paperForm: { ...form, source: "legacy_guest", hasFile: false, unattributed: true },
    });
    const s = currentConsents([old], ath, { now: inside }).transport;
    expect(s.graceUntil).toBe("2026-12-28T09:00:00.000Z");
  });

  it("an attributed legacy transport yes is unchanged (no grace)", () => {
    const s = currentConsents([legacy({ kind: "transport" })], ath, { now: after }).transport;
    expect(s.graceUntil ?? null).toBeNull();
    expect(consentInForce("transport", s, after)).toBe(true);
  });
});

describe("adults (CTO ruling, FIG-88, 28 Nov): the athlete's own decision supersedes", () => {
  const t1 = "2025-01-01T09:00:00.000Z";
  const t2 = "2025-06-01T09:00:00.000Z";
  const t3 = "2026-11-28T09:00:00.000Z";
  const g1 = entry({ id: "cns_g1", kind: "ai", by: "usr_mum", at: t1, basis: "person" });
  const g2 = entry({ id: "cns_g2", kind: "ai", by: "usr_dad", at: t2, basis: "person" });

  it("names the guardian's latest decision for that kind, before the athlete's first own one", () => {
    expect(supersededGuardianDecision([g1, g2], ath, "ai", "usr_self")).toBe("cns_g2");
    expect(supersededGuardianDecision([g2, g1], ath, "ai", "usr_self")).toBe("cns_g2");
  });

  it("nothing once the athlete decided themself, with no guardian decision, or for other kinds", () => {
    const own = entry({ id: "cns_own", kind: "ai", by: "usr_self", at: t3, basis: "person" });
    expect(supersededGuardianDecision([g1, own], ath, "ai", "usr_self")).toBeNull();
    expect(supersededGuardianDecision([], ath, "ai", "usr_self")).toBeNull();
    expect(supersededGuardianDecision([g1], ath, "video_analysis", "usr_self")).toBeNull();
    expect(supersededGuardianDecision([g1], "ath_other", "ai", "usr_self")).toBeNull();
  });
});

describe("R6 adults (CTO ruling, FIG-88, 28 Nov): from 18 the athlete decides every kind", () => {
  const child = "2026-03-01T09:00:00.000Z";
  const adultAt = "2026-11-28T09:00:00.000Z";
  const mum = (kind: ConsentCenterKind, granted: boolean, at = child) =>
    entry({
      id: `cns_mum_${kind}`,
      kind,
      by: "usr_mum",
      byName: "Mona",
      at,
      basis: "person",
      granted,
    });
  const self = (kind: ConsentCenterKind, granted: boolean, at = adultAt) =>
    entry({
      id: `cns_self_${kind}`,
      kind,
      by: "usr_self",
      byName: "Rami",
      at,
      basis: "person",
      granted,
      byAthlete: true,
    });

  it("a guardian decides only while the athlete is a child; an unknown age reads as a child", () => {
    expect(ADULT_CONSENT_AGE).toBe(18);
    expect(guardianDecides(17)).toBe(true);
    expect(guardianDecides(18)).toBe(false);
    expect(guardianDecides(40)).toBe(false);
    expect(guardianDecides(Number.NaN)).toBe(true);
    // Every kind is the athlete's own from 18, not only AI and the video kinds.
    expect(SELF_DECIDED_CONSENT_KINDS).toEqual(CONSENT_CENTER_KINDS);
  });

  it("the guardian's childhood answer still counts, on every kind, until the adult answers", () => {
    for (const kind of CONSENT_CENTER_KINDS) {
      const s = currentConsents([mum(kind, true)], ath, { adult: true })[kind];
      expect(s, kind).toMatchObject({ granted: true, byName: "Mona", adultToAnswer: true });
    }
  });

  it("the adult's first answer supersedes it on every kind, even a guardian's own standing no", () => {
    // A yes over the guardian's yes, a no over it, and a yes over the guardian's own no (R1 never
    // lets one person's no stand over the adult's own decision).
    const pairs: [boolean, boolean][] = [
      [true, false],
      [true, true],
      [false, true],
    ];
    for (const kind of CONSENT_CENTER_KINDS) {
      for (const [before, own] of pairs) {
        const s = currentConsents([mum(kind, before), self(kind, own)], ath, { adult: true })[kind];
        expect(s, `${kind} ${before}->${own}`).toMatchObject({
          granted: own,
          byName: "Rami",
          basis: "person",
          adultToAnswer: false,
        });
      }
    }
  });

  it("once the adult answered, a later guardian or paper decision does not count", () => {
    const later = "2026-12-01T09:00:00.000Z";
    const s = currentConsents(
      [mum("photo", true), self("photo", false), mum("photo", true, later), paper({ at: later })],
      ath,
      { adult: true },
    ).photo;
    expect(s).toMatchObject({ granted: false, byName: "Rami", adultToAnswer: false });
    // The decisions that count are the adult's own; the rest stay as history.
    expect(
      countedDecisions([mum("photo", true), self("photo", false), paper({ at: later })]).map(
        (e) => e.id,
      ),
    ).toEqual(["cns_self_photo"]);
    expect(countedDecisions([mum("photo", true)]).map((e) => e.id)).toEqual(["cns_mum_photo"]);
  });

  it("asks the adult only about kinds they have not answered themself; never a child", () => {
    const set = currentConsents([mum("photo", true), self("transport", true)], ath, {
      adult: true,
    });
    expect(set.photo.adultToAnswer).toBe(true);
    expect(set.marketing.adultToAnswer).toBe(true);
    expect(set.transport.adultToAnswer).toBe(false);
    const childSet = currentConsents([mum("photo", true)], ath);
    expect(CONSENT_CENTER_KINDS.some((k) => childSet[k].adultToAnswer)).toBe(false);
  });
});

describe("CTO ruling (1) (ACA-2584 r8): a legacy record from after the 18th birthday is history, not counted", () => {
  // Born 1 March 2008: 18 on 1 March 2026.
  const dob = "2008-03-01";
  const childhood = "2025-09-01T09:00:00.000Z";
  const afterEighteen = "2026-06-01T09:00:00.000Z";

  it("dates a record against the 18th birthday; an unknown date of birth or time reads as a child's record", () => {
    expect(legacyRecordedAfterAdult(dob, "2026-02-28T23:59:00.000Z")).toBe(false);
    expect(legacyRecordedAfterAdult(dob, "2026-03-01T00:00:00.000Z")).toBe(true);
    expect(legacyRecordedAfterAdult(dob, new Date(afterEighteen))).toBe(true);
    expect(legacyRecordedAfterAdult(null, afterEighteen)).toBe(false);
    expect(legacyRecordedAfterAdult(undefined, afterEighteen)).toBe(false);
    expect(legacyRecordedAfterAdult("", afterEighteen)).toBe(false);
    expect(legacyRecordedAfterAdult(dob, "not a time")).toBe(false);
  });

  it("a post-18 legacy medical-sharing yes does not count: medical sharing is off when nothing else is on record", () => {
    const late = legacy({ kind: "medical_sharing", at: afterEighteen, recordedAfterAdult: true });
    expect(countedDecisions([late])).toEqual([]);
    const s = currentConsents([late], ath, { adult: true }).medical_sharing;
    expect(s).toMatchObject({ granted: false, at: null, notCountedAfterAdult: 1 });
    expect(consentInForce("medical_sharing", s)).toBe(false);
    // A guardian's own post-18 row is not counted either.
    const mumLate = entry({
      kind: "medical_sharing",
      by: "usr_mum",
      basis: "person",
      at: afterEighteen,
      recordedAfterAdult: true,
    });
    expect(currentConsents([mumLate], ath, { adult: true }).medical_sharing.granted).toBe(false);
  });

  it("a pre-18 legacy medical-sharing yes still counts as the childhood answer", () => {
    const early = legacy({ kind: "medical_sharing", at: childhood });
    const s = currentConsents([early], ath, { adult: true }).medical_sharing;
    expect(s).toMatchObject({ granted: true, basis: "paper_legacy", adultToAnswer: true });
    expect(s.notCountedAfterAdult).toBeUndefined();
    expect(consentInForce("medical_sharing", s)).toBe(true);
  });

  it("the childhood answer stands over a post-18 guardian or staff record, yes or no, which stays in the history", () => {
    const mumYes = entry({
      id: "cns_mum",
      kind: "transport",
      by: "usr_mum",
      basis: "person",
      at: childhood,
    });
    const mumNoLate = entry({
      id: "cns_mum_late",
      kind: "transport",
      by: "usr_mum",
      basis: "person",
      granted: false,
      at: afterEighteen,
      recordedAfterAdult: true,
    });
    const deskLate = legacy({
      id: "cns_desk_late",
      kind: "transport",
      at: afterEighteen,
      recordedAfterAdult: true,
    });
    const s = currentConsents([mumYes, mumNoLate, deskLate], ath, { adult: true }).transport;
    expect(s).toMatchObject({ granted: true, at: childhood, notCountedAfterAdult: 2 });
    expect(countedDecisions([mumYes, mumNoLate, deskLate]).map((e) => e.id)).toEqual(["cns_mum"]);
    // Never the decision the adult's first own answer supersedes.
    expect(
      supersededGuardianDecision([mumYes, mumNoLate, deskLate], ath, "transport", "usr_self"),
    ).toBe("cns_mum");
  });
});

describe("CTO ruling (2) (ACA-2584 r8): AI keeps the stricter rule, the intended exception to R6", () => {
  const child = "2025-09-01T09:00:00.000Z";
  const adultAt = "2026-11-28T09:00:00.000Z";
  const mum = (kind: ConsentCenterKind) =>
    entry({ id: `cns_mum_${kind}`, kind, by: "usr_mum", basis: "person", at: child });

  it("AI is the only kind whose guardian answer ends at 18", () => {
    expect(GUARDIAN_ANSWER_ENDS_AT_ADULT_KINDS).toEqual(["ai"]);
  });

  it("intended exception: a guardian's AI answer stops counting at 18 and AI stays off until the adult answers, while every other kind keeps the childhood answer", () => {
    const entries = [mum("ai"), mum("photo"), mum("video_analysis")];
    const adult = currentConsents(adultCountedEntries(entries, ath, "usr_self"), ath, {
      adult: true,
    });
    expect(adult.ai.granted).toBe(false);
    expect(adult.photo).toMatchObject({ granted: true, byName: "Dana Desk" });
    expect(adult.video_analysis.granted).toBe(true);
    // With no own account the adult can't have answered: AI stays off.
    expect(currentConsents(adultCountedEntries(entries, ath, null), ath).ai.granted).toBe(false);
    // The adult's own answer is the one that counts.
    const own = entry({
      id: "cns_self_ai",
      kind: "ai",
      by: "usr_self",
      basis: "person",
      at: adultAt,
      byAthlete: true,
    });
    const answered = currentConsents(adultCountedEntries([...entries, own], ath, "usr_self"), ath, {
      adult: true,
    });
    expect(answered.ai).toMatchObject({ granted: true, at: adultAt });
    // Another athlete's entries pass through untouched.
    const other = entry({ id: "cns_other", athleteId: "ath_other", kind: "ai", by: "usr_mum" });
    expect(adultCountedEntries([other], ath, "usr_self")).toEqual([other]);
  });
});

describe("kind guards", () => {
  it("narrow a string to a listed kind without a cast", () => {
    expect(isConsentCenterKind("transport")).toBe(true);
    expect(isConsentCenterKind("selfie")).toBe(false);
    expect(includesValue(["a", "b"], "b")).toBe(true);
    expect(includesValue(["a", "b"], "c")).toBe(false);
    expect(isPaperFormKind("marketing")).toBe(false);
  });
});
