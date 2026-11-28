import { describe, expect, it } from "vitest";

import {
  canMovePortraitReview,
  decidePortraitReview,
  initialPortraitReviewStatus,
  PORTRAIT_REVIEW_STATUSES,
  PORTRAIT_REVIEW_STEP,
  portraitImageSignableFor,
  portraitReviewActionsFor,
  portraitReviewAudit,
  portraitReviewDrops,
  portraitReviewNotice,
  type PortraitReviewer,
  type PortraitUnderReview,
  portraitUseFor,
  portraitVisibleTo,
} from "./mediaday-review";

/* MD-5 (ACA-1101): a coach reviews a studio portrait first, then the athlete's own guardian (an adult
 * athlete for themselves) approves it; public use only with a Marketing consent. */

const portrait = (over: Partial<PortraitUnderReview> = {}): PortraitUnderReview => ({
  status: "awaiting_coach",
  athleteAdult: false,
  aiPortrait: true,
  marked: true,
  flags: [],
  ...over,
});

const nobody: PortraitReviewer = {
  userId: "usr_x",
  canCoachReview: false,
  isGuardian: false,
  isAthlete: false,
};
const coach: PortraitReviewer = { ...nobody, userId: "usr_coach", canCoachReview: true };
const guardian: PortraitReviewer = { ...nobody, userId: "usr_parent", isGuardian: true };
const otherParent: PortraitReviewer = { ...nobody, userId: "usr_other" };
const athlete: PortraitReviewer = { ...nobody, userId: "usr_athlete", isAthlete: true };

describe("initialPortraitReviewStatus", () => {
  it("starts with the coach only for a made portrait whose checks passed", () => {
    expect(initialPortraitReviewStatus({ status: "succeeded", checks: "pass" })).toBe(
      "awaiting_coach",
    );
    expect(initialPortraitReviewStatus({ status: "succeeded", checks: "refuse" })).toBeNull();
    expect(initialPortraitReviewStatus({ status: "succeeded", checks: null })).toBeNull();
    expect(initialPortraitReviewStatus({ status: "failed", checks: "pass" })).toBeNull();
  });
});

describe("the review order", () => {
  it("goes coach first, then the family", () => {
    expect(canMovePortraitReview("awaiting_coach", "awaiting_family")).toBe(true);
    expect(canMovePortraitReview("awaiting_coach", "coach_returned")).toBe(true);
    expect(canMovePortraitReview("awaiting_family", "approved")).toBe(true);
    expect(canMovePortraitReview("awaiting_family", "declined")).toBe(true);
    expect(canMovePortraitReview("approved", "declined")).toBe(true);
  });

  it("never skips the coach or reopens a final portrait", () => {
    expect(canMovePortraitReview("awaiting_coach", "approved")).toBe(false);
    expect(canMovePortraitReview("coach_returned", "awaiting_family")).toBe(false);
    expect(canMovePortraitReview("declined", "approved")).toBe(false);
    expect(canMovePortraitReview("approved", "awaiting_family")).toBe(false);
  });

  it("drops the image of a returned or declined portrait only", () => {
    const dropped = PORTRAIT_REVIEW_STATUSES.filter(portraitReviewDrops);
    expect(dropped).toEqual(["coach_returned", "declined"]);
  });
});

describe("the coach step", () => {
  it("passes a portrait to the family", () => {
    expect(decidePortraitReview(portrait(), coach, { action: "coach_approve" })).toEqual({
      ok: true,
      from: "awaiting_coach",
      to: "awaiting_family",
      step: "coach_approved",
      reason: null,
      drops: false,
    });
  });

  it("sends a portrait back only with a closed reason code", () => {
    expect(decidePortraitReview(portrait(), coach, { action: "coach_return" })).toEqual({
      ok: false,
      code: "mediaday_review_reason_required",
    });
    expect(
      decidePortraitReview(portrait(), coach, { action: "coach_return", reason: "his nose" }),
    ).toEqual({ ok: false, code: "mediaday_review_reason_required" });
    expect(
      decidePortraitReview(portrait(), coach, { action: "coach_return", reason: "kit" }),
    ).toMatchObject({ ok: true, to: "coach_returned", reason: "kit", drops: true });
  });

  it("needs every borderline flag acknowledged", () => {
    const p = portrait({ flags: ["likeness_borderline", "age_borderline"] });
    expect(
      decidePortraitReview(p, coach, {
        action: "coach_approve",
        acknowledged: ["likeness_borderline"],
      }),
    ).toEqual({ ok: false, code: "mediaday_review_flags_unacknowledged" });
    expect(
      decidePortraitReview(p, coach, {
        action: "coach_approve",
        acknowledged: ["age_borderline", "likeness_borderline"],
      }),
    ).toMatchObject({ ok: true });
  });

  it("refuses to pass without the consent or the AI-made mark, but still sends back", () => {
    expect(
      decidePortraitReview(portrait({ aiPortrait: false }), coach, { action: "coach_approve" }),
    ).toEqual({ ok: false, code: "mediaday_consent_missing" });
    expect(
      decidePortraitReview(portrait({ marked: false }), coach, { action: "coach_approve" }),
    ).toEqual({ ok: false, code: "mediaday_portrait_unmarked" });
    expect(
      decidePortraitReview(portrait({ aiPortrait: false }), coach, {
        action: "coach_return",
        reason: "other",
      }),
    ).toMatchObject({ ok: true });
  });

  it("is staff only: a guardian cannot pass their own child's draft (they cannot see it)", () => {
    expect(decidePortraitReview(portrait(), guardian, { action: "coach_approve" })).toEqual({
      ok: false,
      code: "mediaday_portrait_not_found",
    });
  });
});

describe("the family step", () => {
  const waiting = portrait({ status: "awaiting_family" });

  it("lets the child's own guardian approve or decline", () => {
    expect(decidePortraitReview(waiting, guardian, { action: "family_approve" })).toMatchObject({
      ok: true,
      to: "approved",
      step: "approved",
    });
    expect(decidePortraitReview(waiting, guardian, { action: "family_decline" })).toMatchObject({
      ok: true,
      to: "declined",
      drops: true,
    });
  });

  it("never lets another family, the child or staff decide for a child", () => {
    expect(decidePortraitReview(waiting, otherParent, { action: "family_approve" })).toEqual({
      ok: false,
      code: "mediaday_portrait_not_found",
    });
    expect(decidePortraitReview(waiting, athlete, { action: "family_approve" })).toEqual({
      ok: false,
      code: "mediaday_portrait_not_found",
    });
    expect(decidePortraitReview(waiting, coach, { action: "family_approve" })).toEqual({
      ok: false,
      code: "mediaday_review_not_allowed",
    });
  });

  it("lets an adult athlete decide for themselves, and not a guardian", () => {
    const adult = portrait({ status: "awaiting_family", athleteAdult: true });
    expect(decidePortraitReview(adult, athlete, { action: "family_approve" })).toMatchObject({
      ok: true,
    });
    expect(decidePortraitReview(adult, guardian, { action: "family_approve" })).toEqual({
      ok: false,
      code: "mediaday_portrait_not_found",
    });
  });

  it("cannot approve before the coach has passed it", () => {
    expect(
      decidePortraitReview(
        portrait(),
        { ...coach, isGuardian: true },
        { action: "family_approve" },
      ),
    ).toEqual({ ok: false, code: "mediaday_review_wrong_status" });
  });

  it("needs the consent to approve, never to decline", () => {
    const noConsent = portrait({ status: "awaiting_family", aiPortrait: false });
    expect(decidePortraitReview(noConsent, guardian, { action: "family_approve" })).toEqual({
      ok: false,
      code: "mediaday_consent_missing",
    });
    expect(decidePortraitReview(noConsent, guardian, { action: "family_decline" })).toMatchObject({
      ok: true,
    });
  });

  it("can take an approval back", () => {
    const approved = portrait({ status: "approved" });
    expect(decidePortraitReview(approved, guardian, { action: "family_decline" })).toMatchObject({
      ok: true,
      from: "approved",
      to: "declined",
    });
    expect(decidePortraitReview(approved, guardian, { action: "family_approve" })).toEqual({
      ok: false,
      code: "mediaday_review_wrong_status",
    });
  });
});

describe("who sees it", () => {
  it("hides a draft from the family and shows staff every status", () => {
    for (const status of PORTRAIT_REVIEW_STATUSES) {
      expect(portraitVisibleTo(portrait({ status }), coach)).toBe(true);
      expect(portraitVisibleTo(portrait({ status }), otherParent)).toBe(false);
    }
    expect(portraitVisibleTo(portrait({ status: "awaiting_coach" }), guardian)).toBe(false);
    expect(portraitVisibleTo(portrait({ status: "coach_returned" }), guardian)).toBe(false);
    expect(portraitVisibleTo(portrait({ status: "awaiting_family" }), guardian)).toBe(true);
  });

  it("signs the image only while visible, kept, marked and consented", () => {
    expect(portraitImageSignableFor(portrait({ status: "awaiting_family" }), guardian)).toBe(true);
    expect(portraitImageSignableFor(portrait({ status: "declined" }), guardian)).toBe(false);
    expect(portraitImageSignableFor(portrait({ status: "coach_returned" }), coach)).toBe(false);
    expect(
      portraitImageSignableFor(portrait({ status: "approved", aiPortrait: false }), guardian),
    ).toBe(false);
    expect(portraitImageSignableFor(portrait({ status: "approved", marked: false }), coach)).toBe(
      false,
    );
  });
});

describe("portraitReviewActionsFor", () => {
  it("offers the buttons the server would accept", () => {
    expect(portraitReviewActionsFor(portrait(), coach)).toEqual(["coach_approve", "coach_return"]);
    expect(portraitReviewActionsFor(portrait({ aiPortrait: false }), coach)).toEqual([
      "coach_return",
    ]);
    expect(portraitReviewActionsFor(portrait({ status: "awaiting_family" }), guardian)).toEqual([
      "family_approve",
      "family_decline",
    ]);
    expect(portraitReviewActionsFor(portrait({ status: "approved" }), guardian)).toEqual([
      "family_decline",
    ]);
    expect(portraitReviewActionsFor(portrait(), guardian)).toEqual([]);
    expect(portraitReviewActionsFor(portrait({ status: "declined" }), coach)).toEqual([]);
  });
});

describe("portraitUseFor", () => {
  it("uses an approved portrait in the academy, and publicly only with Marketing consent", () => {
    expect(portraitUseFor("approved", { aiPortrait: true, marketing: false })).toEqual({
      academy: true,
      public: false,
    });
    expect(portraitUseFor("approved", { aiPortrait: true, marketing: true })).toEqual({
      academy: true,
      public: true,
    });
    expect(portraitUseFor("approved", { aiPortrait: false, marketing: true })).toEqual({
      academy: false,
      public: false,
    });
    for (const status of PORTRAIT_REVIEW_STATUSES.filter((s) => s !== "approved")) {
      expect(portraitUseFor(status, { aiPortrait: true, marketing: true })).toEqual({
        academy: false,
        public: false,
      });
    }
  });
});

describe("notices and audit", () => {
  it("tells the family when it waits for them and the requester otherwise", () => {
    expect(portraitReviewNotice("awaiting_family")?.to).toBe("family");
    expect(portraitReviewNotice("coach_returned")?.to).toBe("requester");
    expect(portraitReviewNotice("approved")?.to).toBe("requester");
    expect(portraitReviewNotice("declined")?.to).toBe("requester");
    expect(portraitReviewNotice("awaiting_coach")).toBeNull();
  });

  it("names steps the audit and analytics catalogues carry", () => {
    const catalogued = ["coach_approved", "coach_returned", "approved", "declined"];
    expect(Object.values(PORTRAIT_REVIEW_STEP).sort()).toEqual([...catalogued].sort());
  });

  it("records ids, status words, a reason code and a count only", () => {
    const d = decidePortraitReview(portrait(), coach, { action: "coach_return", reason: "kit" });
    if (!d.ok) throw new Error("expected ok");
    const line = portraitReviewAudit({ id: "prt_1", athleteId: "ath_1" }, d);
    expect(line).toEqual({
      action: "portrait.coach_returned",
      scopePath: "root",
      target: { type: "portrait", id: "prt_1", athleteId: "ath_1" },
      changes: [
        {
          field: "reviewStatus",
          before: "awaiting_coach",
          after: "coach_returned",
          class: "internal",
        },
        { field: "returnReason", after: "kit", class: "internal" },
      ],
      dedupeKey: "portrait.coach_returned:prt_1:awaiting_coach",
    });
    const ok = decidePortraitReview(portrait({ flags: ["kit_borderline"] }), coach, {
      action: "coach_approve",
      acknowledged: ["kit_borderline"],
    });
    if (!ok.ok) throw new Error("expected ok");
    expect(portraitReviewAudit({ id: "prt_1", athleteId: "ath_1" }, ok, 1).changes).toContainEqual({
      field: "flagsAcknowledged",
      after: 1,
      class: "internal",
    });
  });
});
