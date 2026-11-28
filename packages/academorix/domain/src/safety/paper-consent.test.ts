import { describe, expect, it } from "vitest";

import {
  canShowInMedia,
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
  type ConsentEntry,
  type PaperFormRef,
  ownLatestDecision,
  pendingPaperDecision,
  standingDecision,
} from "./consent";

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
    const c = currentConsents([tick], ath).transport;
    expect(c.basis).toBe("paper_legacy");
    expect(consentStanding("transport", c)).toBe("unconfirmed");
    expect(
      consentStanding("transport", currentConsents([legacy({ kind: "transport" })], ath).transport),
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

describe("kind guards", () => {
  it("narrow a string to a listed kind without a cast", () => {
    expect(isConsentCenterKind("transport")).toBe(true);
    expect(isConsentCenterKind("selfie")).toBe(false);
    expect(includesValue(["a", "b"], "b")).toBe(true);
    expect(includesValue(["a", "b"], "c")).toBe(false);
    expect(isPaperFormKind("marketing")).toBe(false);
  });
});
