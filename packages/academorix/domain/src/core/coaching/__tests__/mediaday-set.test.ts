import { describe, expect, it } from "vitest";

import { PHOTO_CONSENT_TEXT_VERSION } from "../../safety/consent";
import {
  MEDIADAY_PREPARING_HOLD_DAYS,
  MEDIADAY_READINESS,
  MEDIADAY_READINESS_DISPLAY,
  MEDIADAY_REFERENCE_RETENTION_DAYS,
  MEDIADAY_RETENTION_AUDIT_ACTION,
  MEDIADAY_WITHDRAWAL_AUDIT_ACTION,
  canMoveSet,
  effectivePose,
  isLookMinAge,
  mediadayReadiness,
  mediadayWithdrawalPlan,
  portraitJobConsentAt,
  isDraftTextVersion,
  isProcessingTextVersion,
  mediadayLookStatus,
  mediadaySetCounts,
  referencePhotoDeleteAt,
  referencePhotoDue,
  referencePhotosDue,
  retentionAuditChanges,
  setHoldsReferencePhotos,
  sportHoldsBall,
  withdrawalAuditChanges,
  type MediadayAthleteHoldings,
  type MediadayPhotoConsentRead,
  type MediadaySetStatus,
  type ReferencePhotoRetentionSet,
} from "../mediaday-set";

/*
 * ACA-867 slices 1 and 2: the consent check at job time, deletion on a withdrawal, reference photo
 * retention (CTO 2 Dec: 30 days after upload unless a scheduled or live set holds it, the ended-set
 * path, the athlete leaving), the look's status, the set counts, and the audit changes (counts
 * only). Pure: no I/O.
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

describe("reference photo retention (CTO 2 Dec)", () => {
  const DAY = 86_400_000;
  const daysAgo = (d: number) => new Date(NOW.getTime() - d * DAY).toISOString();
  const daysAhead = (d: number) => new Date(NOW.getTime() + d * DAY).toISOString().slice(0, 10);
  /** A set created 10 days ago with no start date unless given. */
  const set = (
    status: MediadaySetStatus,
    finishedAt: string | null = null,
    extra: Partial<ReferencePhotoRetentionSet> = {},
  ): ReferencePhotoRetentionSet => ({
    status,
    finishedAt,
    createdAt: daysAgo(10),
    startsOn: null,
    ...extra,
  });
  const photo = (
    id: string,
    addedDaysAgo: number,
    sets: ReferencePhotoRetentionSet[],
    membershipEnded = false,
  ) => ({ id, addedAt: daysAgo(addedDaysAgo), sets, membershipEnded });

  it("deletes a photo 31 days after upload when no set holds it", () => {
    const p = photo("mdr_old", 31, []);
    expect(referencePhotoDue(p, NOW)).toEqual({
      at: new Date(Date.parse(p.addedAt) + MEDIADAY_REFERENCE_RETENTION_DAYS * DAY).toISOString(),
      reason: "unattached",
    });
    expect(referencePhotosDue([p], NOW)).toEqual([{ id: "mdr_old", reason: "unattached" }]);
    expect(referencePhotosDue([photo("mdr_new", 29, [])], NOW)).toEqual([]);
  });

  it("keeps a 31-day-old photo attached to a scheduled (future) set, and to any live set", () => {
    expect(referencePhotoDue(photo("mdr_future", 31, [set("preparing")]), NOW)).toBeNull();
    for (const status of ["making", "in_review", "with_families"] as const)
      expect(referencePhotoDue(photo("mdr_live", 90, [set(status)]), NOW)).toBeNull();
    // A live set wins over an older ended one.
    expect(
      referencePhotosDue(
        [photo("mdr_mixed", 120, [set("finished", daysAgo(60)), set("preparing")])],
        NOW,
      ),
    ).toEqual([]);
  });

  it("follows the existing path once the set ended: 30 days after the last set ended", () => {
    const ended = photo("mdr_ended", 60, [
      set("finished", daysAgo(40)),
      set("stopped", daysAgo(10)),
    ]);
    expect(referencePhotoDeleteAt(ended, NOW)).toBe(
      new Date(Date.parse(daysAgo(10)) + MEDIADAY_REFERENCE_RETENTION_DAYS * DAY).toISOString(),
    );
    expect(referencePhotosDue([ended], NOW)).toEqual([]);
    const gone = photo("mdr_gone", 60, [set("finished", daysAgo(31))]);
    expect(referencePhotosDue([gone], NOW)).toEqual([{ id: "mdr_gone", reason: "set_ended" }]);
    // A recent upload after an old set keeps its own 30 days.
    expect(
      referencePhotoDue(photo("mdr_late", 5, [set("finished", daysAgo(50))]), NOW)?.reason,
    ).toBe("unattached");
  });

  it("caps a scheduled set: a start date at most 60 days away holds, a later one does not", () => {
    expect(MEDIADAY_PREPARING_HOLD_DAYS).toBe(60);
    const near = set("preparing", null, { startsOn: daysAhead(59), createdAt: daysAgo(200) });
    const edge = set("preparing", null, { startsOn: daysAhead(60) });
    const far = set("preparing", null, { startsOn: daysAhead(61) });
    expect(setHoldsReferencePhotos(near, NOW)).toBe(true);
    expect(setHoldsReferencePhotos(edge, NOW)).toBe(true);
    expect(setHoldsReferencePhotos(far, NOW)).toBe(false);
    // A 31-day-old photo for a set 61 days out falls under the 30-day rule now.
    expect(referencePhotosDue([photo("mdr_far", 31, [far])], NOW)).toEqual([
      { id: "mdr_far", reason: "unattached" },
    ]);
    expect(referencePhotosDue([photo("mdr_near", 31, [near])], NOW)).toEqual([]);
    // Today counts as a date still to come.
    const today = set("preparing", null, { startsOn: daysAhead(0), createdAt: daysAgo(400) });
    expect(setHoldsReferencePhotos(today, NOW)).toBe(true);
  });

  it("caps a scheduled set with no date at 60 days after it was created", () => {
    const young = set("preparing", null, { createdAt: daysAgo(59) });
    const old = set("preparing", null, { createdAt: daysAgo(61) });
    expect(setHoldsReferencePhotos(young, NOW)).toBe(true);
    expect(setHoldsReferencePhotos(old, NOW)).toBe(false);
    expect(referencePhotosDue([photo("mdr_young", 45, [young])], NOW)).toEqual([]);
    expect(referencePhotosDue([photo("mdr_old_set", 45, [old])], NOW)).toEqual([
      { id: "mdr_old_set", reason: "unattached" },
    ]);
    // A fresh photo on an expired set still has its own 30 days.
    expect(referencePhotosDue([photo("mdr_fresh", 10, [old])], NOW)).toEqual([]);
    // A date that passed without the set starting falls back to the creation clock.
    const missed = set("preparing", null, { startsOn: daysAhead(-3), createdAt: daysAgo(61) });
    expect(setHoldsReferencePhotos(missed, NOW)).toBe(false);
    const missedYoung = set("preparing", null, { startsOn: daysAhead(-3), createdAt: daysAgo(20) });
    expect(setHoldsReferencePhotos(missedYoung, NOW)).toBe(true);
    // An unreadable creation time holds nothing; sets under way always hold, ended ones never.
    expect(setHoldsReferencePhotos(set("preparing", null, { createdAt: "x" }), NOW)).toBe(false);
    expect(setHoldsReferencePhotos(set("making", null, { createdAt: daysAgo(500) }), NOW)).toBe(
      true,
    );
    expect(setHoldsReferencePhotos(set("finished", daysAgo(1)), NOW)).toBe(false);
  });

  it("deletes the photo at once when the athlete left the academy, even for a live set", () => {
    expect(referencePhotosDue([photo("mdr_left", 1, [set("preparing")], true)], NOW)).toEqual([
      { id: "mdr_left", reason: "athlete_left" },
    ]);
  });

  it("keeps a photo whose upload time can't be read, and audits counts per reason only", () => {
    expect(
      referencePhotoDue({ addedAt: "not a date", sets: [], membershipEnded: true }, NOW),
    ).toBeNull();
    const due = [
      { id: "mdr_a", reason: "unattached" as const },
      { id: "mdr_b", reason: "athlete_left" as const },
      { id: "mdr_c", reason: "unattached" as const },
    ];
    expect(MEDIADAY_RETENTION_AUDIT_ACTION).toBe("portrait.references_expired");
    const changes = retentionAuditChanges(due);
    expect(changes).toEqual([
      { field: "referencePhotosDeleted", after: 3, class: "internal" },
      { field: "unattached", after: 2, class: "internal" },
      { field: "afterSetEnded", after: 0, class: "internal" },
      { field: "athleteLeft", after: 1, class: "internal" },
    ]);
    expect(JSON.stringify(changes)).not.toMatch(/mdr_/);
  });
});

describe("the academy look and set counts (slice 2)", () => {
  it("is in use once the crest and a shirt or tracksuit are sharp", () => {
    expect(mediadayLookStatus({ shirt: "sharp", crest: "sharp", tracksuit: null })).toBe("in_use");
    expect(mediadayLookStatus({ shirt: null, crest: "sharp", tracksuit: "sharp" })).toBe("in_use");
    expect(mediadayLookStatus({ shirt: "sharp", crest: null, tracksuit: null })).toBe("refused");
    expect(mediadayLookStatus({ shirt: "too_blurry", crest: "sharp", tracksuit: null })).toBe(
      "refused",
    );
    expect(mediadayLookStatus({ shirt: "sharp", crest: "has_person", tracksuit: null })).toBe(
      "refused",
    );
    expect(mediadayLookStatus({ shirt: "pending", crest: "sharp", tracksuit: null })).toBe(
      "checking",
    );
  });

  it("answers the ball per sport from sport data, and none for an unknown key", () => {
    expect(effectivePose("ball_under_arm", sportHoldsBall("football"))).toBe("ball_under_arm");
    expect(effectivePose("ball_under_arm", sportHoldsBall("swimming"))).toBe("arms_crossed");
    expect(sportHoldsBall("not-a-sport")).toBe(false);
  });

  it("accepts a written processing text version and refuses a draft", () => {
    expect(isProcessingTextVersion("mediaday-processing-2026-12")).toBe(true);
    expect(isProcessingTextVersion("")).toBe(false);
    expect(isProcessingTextVersion("Has Spaces")).toBe(false);
    expect(isDraftTextVersion("mediaday-processing-2026-12-draft")).toBe(true);
    expect(isDraftTextVersion("mediaday-processing-2026-12")).toBe(false);
  });

  it("counts ready, waiting, no photo and not included", () => {
    expect(
      mediadaySetCounts([
        "ready",
        "ready",
        "waiting_for_family",
        "photo_consent_refused",
        "too_young",
        "no_reference_photo",
        "left_out",
      ]),
    ).toEqual({ ready: 2, waiting: 3, noPhoto: 1, notIncluded: 1 });
  });
});

describe("readiness display (feedback family: icon + word)", () => {
  it("gives every readiness word an icon, a status and its catalogue key", () => {
    for (const r of MEDIADAY_READINESS) {
      const d = MEDIADAY_READINESS_DISPLAY[r];
      expect(d.labelKey).toBe(`mediaday.readiness.${r}`);
      expect(d.icon.length).toBeGreaterThan(0);
    }
  });

  it("shows a photo no as Declined, never as waiting", () => {
    const declined = MEDIADAY_READINESS_DISPLAY.photo_consent_refused;
    const waiting = MEDIADAY_READINESS_DISPLAY.waiting_for_family;
    expect(declined).toEqual({
      tone: "danger",
      icon: "circle-xmark",
      labelKey: "mediaday.readiness.photo_consent_refused",
    });
    expect(declined.icon).not.toBe(waiting.icon);
    expect(declined.tone).not.toBe(waiting.tone);
  });
});
