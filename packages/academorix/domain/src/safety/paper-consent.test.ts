import { describe, expect, it } from "vitest";

import {
  canShowInMedia,
  confirmsPaper,
  consentInForce,
  consentStanding,
  currentConsents,
  isPaperFormKind,
  PAPER_FORM_KINDS,
  PHOTO_CONSENT_TEXT_VERSION,
  type ConsentEntry,
  type PaperFormRef,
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
