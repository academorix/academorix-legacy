import { describe, expect, it } from "vitest";

import { PHOTO_CONSENT_TEXT_VERSION } from "../../safety/consent";
import {
  MEDIADAY_REFERENCE_RETENTION_DAYS,
  MEDIADAY_RETENTION_AUDIT_ACTION,
  MEDIADAY_WITHDRAWAL_AUDIT_ACTION,
  canMoveSet,
  effectivePose,
  isLookMinAge,
  mediadayReadiness,
  mediadayWithdrawalPlan,
  portraitJobConsentAt,
  referencePhotoDeleteAt,
  referencePhotosDue,
  retentionAuditChanges,
  withdrawalAuditChanges,
  type MediadayAthleteHoldings,
  type MediadayPhotoConsentRead,
} from "../mediaday-set";

/*
 * ACA-867 slice 1: the consent check at job time, deletion on a withdrawal, reference photo
 * retention, and the audit changes (counts only). Pure: no I/O.
 */
const NOW = new Date("2026-12-02T10:00:00Z");
const ATH = "ath_a1";

const photoYes = (athleteId = ATH): MediadayPhotoConsentRead => ({
  athleteId,
  state: { granted: true, textVersion: PHOTO_CONSENT_TEXT_VERSION, askAgain: false },
});

describe("portraitJobConsentAt", () => {
  it("lets a job start with a photo yes in force for this athlete and the AI portrait yes", () => {
    expect(
      portraitJobConsentAt({ athleteId: ATH, photo: photoYes(), aiPortrait: "yes" }, NOW),
    ).toEqual({
      ok: true,
    });
  });

  it("fails closed when either consent could not be read", () => {
    expect(portraitJobConsentAt({ athleteId: ATH, photo: null, aiPortrait: "yes" }, NOW)).toEqual({
      ok: false,
      reason: "consent_unreadable",
    });
    expect(
      portraitJobConsentAt({ athleteId: ATH, photo: photoYes(), aiPortrait: null }, NOW),
    ).toEqual({
      ok: false,
      reason: "consent_unreadable",
    });
  });

  it("refuses a consent that covers another athlete", () => {
    expect(
      portraitJobConsentAt(
        { athleteId: ATH, photo: photoYes("ath_other"), aiPortrait: "yes" },
        NOW,
      ),
    ).toEqual({ ok: false, reason: "consent_other_athlete" });
    expect(
      portraitJobConsentAt({ athleteId: "", photo: photoYes(""), aiPortrait: "yes" }, NOW),
    ).toEqual({ ok: false, reason: "consent_other_athlete" });
  });

  it("refuses a photo no, a withdrawn photo yes and a yes to older wording", () => {
    const no = {
      athleteId: ATH,
      state: { granted: false, textVersion: PHOTO_CONSENT_TEXT_VERSION },
    };
    expect(portraitJobConsentAt({ athleteId: ATH, photo: no, aiPortrait: "yes" }, NOW)).toEqual({
      ok: false,
      reason: "photo_consent_missing",
    });
    const old = { athleteId: ATH, state: { granted: true, textVersion: "2020-01-01.1" } };
    expect(portraitJobConsentAt({ athleteId: ATH, photo: old, aiPortrait: "yes" }, NOW)).toEqual({
      ok: false,
      reason: "photo_consent_missing",
    });
  });

  it("reads an unversioned photo yes through the academy's grace, at job time", () => {
    const graceUntil = "2026-12-05T00:00:00Z";
    const unversioned = {
      athleteId: ATH,
      state: { granted: true, textVersion: null, askAgain: true, graceUntil },
    };
    expect(
      portraitJobConsentAt({ athleteId: ATH, photo: unversioned, aiPortrait: "yes" }, NOW),
    ).toEqual({
      ok: true,
    });
    expect(
      portraitJobConsentAt(
        { athleteId: ATH, photo: unversioned, aiPortrait: "yes" },
        new Date("2026-12-06T00:00:00Z"),
      ),
    ).toEqual({ ok: false, reason: "photo_consent_missing" });
  });

  it("needs the AI portrait yes on top of the photo yes", () => {
    for (const ai of ["no", "not_asked", "asked", "no_answer"] as const)
      expect(
        portraitJobConsentAt({ athleteId: ATH, photo: photoYes(), aiPortrait: ai }, NOW),
      ).toEqual({
        ok: false,
        reason: "ai_portrait_consent_missing",
      });
  });
});

describe("mediadayReadiness", () => {
  const ready = {
    included: true,
    photos: "yes" as const,
    aiPortrait: "yes" as const,
    age: 12,
    minAge: 8,
    hasReferencePhoto: true,
  };
  it("is ready only when every input says yes", () => {
    expect(mediadayReadiness(ready)).toBe("ready");
    expect(mediadayReadiness({ ...ready, included: false })).toBe("left_out");
    expect(mediadayReadiness({ ...ready, photos: "no" })).toBe("photo_consent_refused");
    expect(mediadayReadiness({ ...ready, photos: "none" })).toBe("waiting_for_family");
    expect(mediadayReadiness({ ...ready, age: 7 })).toBe("too_young");
    expect(mediadayReadiness({ ...ready, age: null })).toBe("too_young");
    expect(mediadayReadiness({ ...ready, aiPortrait: "asked" })).toBe("waiting_for_family");
    expect(mediadayReadiness({ ...ready, hasReferencePhoto: false })).toBe("no_reference_photo");
  });
});

describe("set rules", () => {
  it("moves a set only forward", () => {
    expect(canMoveSet("preparing", "making")).toBe(true);
    expect(canMoveSet("making", "in_review")).toBe(true);
    expect(canMoveSet("in_review", "with_families")).toBe(true);
    expect(canMoveSet("with_families", "finished")).toBe(true);
    expect(canMoveSet("finished", "making")).toBe(false);
    expect(canMoveSet("stopped", "preparing")).toBe(false);
    expect(canMoveSet("with_families", "stopped")).toBe(false);
  });

  it("freezes the pose per sport and bounds the minimum age", () => {
    expect(effectivePose("ball_under_arm", false)).toBe("arms_crossed");
    expect(effectivePose("ball_under_arm", true)).toBe("ball_under_arm");
    expect(effectivePose("hands_behind", false)).toBe("hands_behind");
    expect(isLookMinAge(6)).toBe(true);
    expect(isLookMinAge(18)).toBe(true);
    expect(isLookMinAge(5)).toBe(false);
    expect(isLookMinAge(19)).toBe(false);
    expect(isLookMinAge(8.5)).toBe(false);
  });
});

describe("mediadayWithdrawalPlan", () => {
  const holdings: MediadayAthleteHoldings = {
    athleteId: ATH,
    jobs: [
      {
        id: "mdp_live",
        status: "queued",
        provider: "fake",
        providerRef: null,
        referenceFileId: "fil_ref",
        kitFileIds: ["fil_lookshirt"],
        resultFileId: null,
        setId: "mds_1",
      },
      {
        id: "mdp_done",
        status: "succeeded",
        provider: "fake",
        providerRef: "fake-portrait-1",
        referenceFileId: "fil_ref",
        kitFileIds: ["fil_ownkit"],
        resultFileId: "fil_result",
        setId: null,
      },
    ],
    referencePhotos: [{ id: "mdr_1", fileId: "fil_ref" }],
    members: [
      { id: "mdm_live", setStatus: "making", included: true },
      { id: "mdm_out", setStatus: "preparing", included: false },
      { id: "mdm_old", setStatus: "finished", included: true },
    ],
  };

  it("cancels live jobs first and deletes portraits, provider copies, reference photos and jobs", () => {
    const plan = mediadayWithdrawalPlan(holdings);
    expect(plan.cancelJobIds).toEqual(["mdp_live"]);
    expect(plan.providerCopies).toEqual([{ provider: "fake", ref: "fake-portrait-1" }]);
    expect(plan.deleteReferencePhotoIds).toEqual(["mdr_1"]);
    expect(plan.deleteJobIds).toEqual(["mdp_live", "mdp_done"]);
    expect(plan.leaveOutMemberIds).toEqual(["mdm_live"]);
  });

  it("deletes each file once and keeps the academy look's kit photos", () => {
    const plan = mediadayWithdrawalPlan(holdings);
    expect(plan.deleteFileIds.sort()).toEqual(["fil_ownkit", "fil_ref", "fil_result"]);
    expect(plan.deleteFileIds).not.toContain("fil_lookshirt");
  });

  it("is empty for an athlete Media day holds nothing about", () => {
    const plan = mediadayWithdrawalPlan({
      athleteId: ATH,
      jobs: [],
      referencePhotos: [],
      members: [],
    });
    expect(Object.values(plan).every((v) => Array.isArray(v) && v.length === 0)).toBe(true);
  });

  it("audits counts only, never an id", () => {
    const changes = withdrawalAuditChanges(mediadayWithdrawalPlan(holdings));
    expect(MEDIADAY_WITHDRAWAL_AUDIT_ACTION).toBe("portrait.withdrawn");
    for (const c of changes) {
      expect(typeof c.after).toBe("number");
      expect(c.class).toBe("internal");
    }
    expect(JSON.stringify(changes)).not.toMatch(/fil_|mdp_|mdr_|mdm_|ath_|fake-portrait/);
  });
});

describe("reference photo retention", () => {
  it("keeps the photo while a set is live, and while the athlete was never in an ended set", () => {
    expect(
      referencePhotoDeleteAt({
        sets: [
          { status: "making", finishedAt: null },
          { status: "finished", finishedAt: "2026-10-01T00:00:00Z" },
        ],
      }),
    ).toBeNull();
    expect(referencePhotoDeleteAt({ sets: [] })).toBeNull();
  });

  it("deletes it the retention days after the last ended set", () => {
    const at = referencePhotoDeleteAt({
      sets: [
        { status: "finished", finishedAt: "2026-10-01T00:00:00Z" },
        { status: "stopped", finishedAt: "2026-11-01T00:00:00Z" },
      ],
    });
    expect(at).toBe(
      new Date(
        Date.parse("2026-11-01T00:00:00Z") + MEDIADAY_REFERENCE_RETENTION_DAYS * 86_400_000,
      ).toISOString(),
    );
  });

  it("lists only the photos due now, and audits a count", () => {
    const due = referencePhotosDue(
      [
        { id: "mdr_due", sets: [{ status: "finished", finishedAt: "2026-10-01T00:00:00Z" }] },
        { id: "mdr_recent", sets: [{ status: "finished", finishedAt: "2026-11-30T00:00:00Z" }] },
        { id: "mdr_live", sets: [{ status: "in_review", finishedAt: null }] },
      ],
      NOW,
    );
    expect(due).toEqual(["mdr_due"]);
    expect(MEDIADAY_RETENTION_AUDIT_ACTION).toBe("portrait.references_expired");
    expect(retentionAuditChanges(due)).toEqual([
      { field: "referencePhotosDeleted", after: 1, class: "internal" },
    ]);
  });
});
