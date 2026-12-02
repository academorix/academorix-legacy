import { describe, expect, it } from "vitest";

import {
  TRIAL_VIDEO_CONSENT_TEXT_VERSION,
  TRIAL_VIDEO_JOINED_KEEP_DAYS,
  TRIAL_VIDEO_RETENTION_DEFAULT_DAYS,
  TRIAL_VIDEO_UNDECIDED_CLOSE_DAYS,
  trialKeepTracks,
  trialVideoOutcome,
  trialVideoConsentGiverError,
  trialVideoConsentPurges,
  trialVideoConsentState,
  trialVideoConsentValid,
  trialVideoPaperPending,
  trialVideoPurgeAt,
  trialVideoRetentionDays,
  trialVideoStats,
  paperFormOnFile,
  type TrialVideoConsent,
  type TrialVideoPaperForm,
} from "../trial-day";

/*
 * Trial-day assessment (video.trialDay): whose footage may be used (fail closed), who stays
 * visible in a trialist's clip, where a trial stands and when its clips and stats are deleted.
 */

const DAY = 86_400_000;
const consent = (over: Partial<TrialVideoConsent> = {}): TrialVideoConsent => ({
  granted: true,
  givenBy: "guardian",
  recordedByUserId: "usr_x",
  recordedAt: "2026-11-01T10:00:00.000Z",
  textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
  ...over,
});

describe("trialVideoConsentValid", () => {
  it("a child's guardian, granted, current text: yes", () => {
    expect(trialVideoConsentValid(consent(), 9)).toBe(true);
  });
  it("no consent, a refusal, an old text or the wrong giver: no", () => {
    expect(trialVideoConsentValid(null, 9)).toBe(false);
    expect(trialVideoConsentValid(undefined, 9)).toBe(false);
    expect(trialVideoConsentValid(consent({ granted: false }), 9)).toBe(false);
    expect(trialVideoConsentValid(consent({ textVersion: "trial-video-v0" }), 9)).toBe(false);
    expect(trialVideoConsentValid(consent({ givenBy: "trialist" }), 9)).toBe(false);
  });
  it("an adult trialist consents for themself; a guardian's consent does not stand at 18", () => {
    expect(trialVideoConsentValid(consent({ givenBy: "trialist" }), 18)).toBe(true);
    expect(trialVideoConsentValid(consent({ givenBy: "guardian" }), 19)).toBe(false);
  });
  it("names the giver error", () => {
    expect(trialVideoConsentGiverError("guardian", 9)).toBeNull();
    expect(trialVideoConsentGiverError("trialist", 9)).toMatch(/guardian/);
    expect(trialVideoConsentGiverError("guardian", 20)).toMatch(/own/);
    expect(trialVideoConsentGiverError("coach", 9)).toMatch(/Say who/);
  });
  it("fails closed on an unreadable age (R6, ACA-2584): neither giver fits, nothing counts", () => {
    expect(trialVideoConsentGiverError("guardian", Number.NaN)).toMatch(/date of birth/);
    expect(trialVideoConsentGiverError("trialist", Number.NaN)).toMatch(/date of birth/);
    expect(trialVideoConsentGiverError("coach", Number.NaN)).toMatch(/Say who/);
    expect(trialVideoConsentValid(consent(), Number.NaN)).toBe(false);
    expect(trialVideoConsentValid(consent({ givenBy: "trialist" }), Number.NaN)).toBe(false);
    // Blurred and kept (ask again), never deleted for it.
    expect(trialVideoConsentState(consent(), Number.NaN)).toBe("ask_again");
    // A paper form on file, whoever signed it, is asked again too.
    const paperForm: TrialVideoPaperForm = {
      fileId: "fil_scan",
      formTemplateId: "dtp_trial",
      formVersion: 2,
      attestedByUserId: "usr_desk",
      attestedAt: "2026-11-28T09:00:00.000Z",
      attestationVersion: "2026-11-28.1",
    };
    for (const signedBy of ["guardian", "trialist"] as const)
      expect(
        trialVideoConsentState(
          consent({ givenBy: "paper_form", paperForm: { ...paperForm, signedBy } }),
          Number.NaN,
        ),
      ).toBe("ask_again");
  });
});

describe("a trial video paper form on file (ACA-2584, CTO ruling FIG-88)", () => {
  const form: TrialVideoPaperForm = {
    fileId: "fil_scan",
    formTemplateId: "dtp_trial",
    formVersion: 2,
    attestedByUserId: "usr_desk",
    attestedAt: "2026-11-28T09:00:00.000Z",
    attestationVersion: "2026-11-28.1",
  };
  const onPaper = (p: TrialVideoPaperForm | null, granted = true) =>
    consent({ givenBy: "paper_form", granted, paperForm: p, textVersion: "paper" });

  it("counts with its scan and form version: a child's guardian's form, an adult's own form", () => {
    expect(paperFormOnFile(form)).toBe(true);
    expect(trialVideoConsentState(onPaper(form), 9)).toBe("valid");
    expect(trialVideoConsentState(onPaper({ ...form, signedBy: "guardian" }), 9)).toBe("valid");
    expect(trialVideoConsentState(onPaper({ ...form, signedBy: "trialist" }), 19)).toBe("valid");
  });

  it("R8: from 18 only the trialist's own signed form counts; a guardian's form is asked again", () => {
    // Fail closed: a form with no signer recorded, or the guardian's, is not the adult's decision.
    // Asked again (blur, keep), never refused, so nothing is deleted on it.
    expect(trialVideoConsentState(onPaper(form), 18)).toBe("ask_again");
    expect(trialVideoConsentState(onPaper({ ...form, signedBy: "guardian" }), 19)).toBe(
      "ask_again",
    );
    expect(trialVideoConsentPurges(trialVideoConsentState(onPaper(form), 19))).toBe(false);
    // A child never signs their own form.
    expect(trialVideoConsentState(onPaper({ ...form, signedBy: "trialist" }), 9)).toBe("ask_again");
  });

  it("R8 (D1): the adult's own form over the guardian's childhood no is valid once nothing is carried over", () => {
    // The guardian's no from the trialist's childhood is not kept on the adult's own record.
    const own = onPaper({ ...form, signedBy: "trialist" });
    expect(own.guardianRefusal ?? null).toBeNull();
    expect(trialVideoPaperPending(own)).toBe(false);
    expect(trialVideoConsentState(own, 19)).toBe("valid");
  });

  it("a migrated legacy record or a form without its scan is asked again, never valid", () => {
    expect(trialVideoConsentState(onPaper({ ...form, legacy: true, fileId: null }), 9)).toBe(
      "ask_again",
    );
    expect(trialVideoConsentState(onPaper({ ...form, fileId: null }), 9)).toBe("ask_again");
    expect(trialVideoConsentState(onPaper({ ...form, formVersion: null }), 9)).toBe("ask_again");
    expect(trialVideoConsentState(onPaper(null), 9)).toBe("ask_again");
  });

  it("a withdrawal over a paper form is a refusal", () => {
    expect(trialVideoConsentState(onPaper(form, false), 9)).toBe("refused");
  });

  it("R1/R2: paper after the guardian's own no is received and waiting, never a yes", () => {
    const refusal = { userId: "usr_mum", at: "2026-11-20T09:00:00.000Z" };
    const pending = { ...onPaper(form), guardianRefusal: refusal };
    expect(trialVideoPaperPending(pending)).toBe(true);
    expect(trialVideoConsentState(pending, 9)).toBe("refused");
    expect(trialVideoConsentValid(pending, 9)).toBe(false);
    // The guardian's own yes in the app clears the no and is valid.
    const confirmed = consent({ recordedByUserId: "usr_mum", guardianRefusal: null });
    expect(trialVideoPaperPending(confirmed)).toBe(false);
    expect(trialVideoConsentState(confirmed, 9)).toBe("valid");
    expect(trialVideoPaperPending(onPaper(form))).toBe(false);
  });
});

describe("trialVideoConsentState: ask again is not a refusal (ACA-2125)", () => {
  it("separates a stale text and a wrong giver (ask again) from a refusal or withdrawal", () => {
    expect(trialVideoConsentState(consent(), 9)).toBe("valid");
    expect(trialVideoConsentState(null, 9)).toBe("missing");
    expect(trialVideoConsentState(consent({ granted: false }), 9)).toBe("refused");
    expect(trialVideoConsentState(consent({ textVersion: "trial-video-v1" }), 9)).toBe("ask_again");
    expect(trialVideoConsentState(consent({ givenBy: "guardian" }), 19)).toBe("ask_again");
  });
  it("a consent text bump never deletes; only an explicit refusal or withdrawal does", () => {
    const v1 = trialVideoConsentState(consent({ textVersion: "trial-video-v1" }), 9);
    expect(trialVideoConsentValid(consent({ textVersion: "trial-video-v1" }), 9)).toBe(false);
    expect(trialVideoConsentPurges(v1)).toBe(false);
    expect(trialVideoConsentPurges("missing")).toBe(false);
    expect(trialVideoConsentPurges("valid")).toBe(false);
    expect(trialVideoConsentPurges(undefined)).toBe(false);
    expect(trialVideoConsentPurges(trialVideoConsentState(consent({ granted: false }), 9))).toBe(
      true,
    );
  });
});

describe("trialVideoOutcome", () => {
  const o = (status: string, decision: string | null, registrationStatus: string | null = null) =>
    trialVideoOutcome({ status, decision, registrationStatus });
  it("open while invited, attended, offered or waitlisted", () => {
    expect(o("invited", null)).toBe("open");
    expect(o("attended", null)).toBe("open");
    expect(o("attended", "offer")).toBe("open");
    expect(o("attended", "waitlist")).toBe("open");
    expect(o("attended", "offer", "submitted")).toBe("open");
  });
  it("closed without joining: no-show, cancelled, declined, request declined or withdrawn", () => {
    expect(o("no_show", null)).toBe("closed");
    expect(o("cancelled", null)).toBe("closed");
    expect(o("attended", "decline")).toBe("closed");
    expect(o("attended", "offer", "declined")).toBe("closed");
    expect(o("attended", "offer", "withdrawn")).toBe("closed");
  });
  it("joined once the request is accepted", () => {
    expect(o("attended", "offer", "accepted")).toBe("joined");
  });
});

describe("trialVideoPurgeAt", () => {
  const session = new Date("2026-11-01T09:00:00.000Z");
  it("closed: the retention after it closed (default 30 days)", () => {
    const closed = new Date("2026-11-03T09:00:00.000Z");
    expect(
      trialVideoPurgeAt({
        outcome: "closed",
        closedAt: closed,
        sessionAt: session,
        retentionDays: 30,
      }),
    ).toEqual(new Date(closed.getTime() + 30 * DAY));
    expect(
      trialVideoPurgeAt({
        outcome: "closed",
        closedAt: closed,
        sessionAt: session,
        retentionDays: 7,
      }),
    ).toEqual(new Date(closed.getTime() + 7 * DAY));
  });
  it("never before the session, and the retention is clamped", () => {
    const before = new Date("2026-10-01T09:00:00.000Z");
    expect(
      trialVideoPurgeAt({
        outcome: "closed",
        closedAt: before,
        sessionAt: session,
        retentionDays: 0,
      }),
    ).toEqual(new Date(session.getTime() + 1 * DAY));
    expect(
      trialVideoPurgeAt({
        outcome: "closed",
        closedAt: null,
        sessionAt: session,
        retentionDays: 999,
      }),
    ).toEqual(new Date(session.getTime() + 90 * DAY));
  });
  it("undecided counts as closed 90 days after the session; joined keeps a year", () => {
    expect(
      trialVideoPurgeAt({ outcome: "open", closedAt: null, sessionAt: session, retentionDays: 30 }),
    ).toEqual(new Date(session.getTime() + (TRIAL_VIDEO_UNDECIDED_CLOSE_DAYS + 30) * DAY));
    expect(
      trialVideoPurgeAt({
        outcome: "joined",
        closedAt: null,
        sessionAt: session,
        retentionDays: 30,
      }),
    ).toEqual(new Date(session.getTime() + TRIAL_VIDEO_JOINED_KEEP_DAYS * DAY));
  });
  it("reads the setting with a default", () => {
    expect(trialVideoRetentionDays(undefined)).toBe(TRIAL_VIDEO_RETENTION_DEFAULT_DAYS);
    expect(trialVideoRetentionDays("12")).toBe(TRIAL_VIDEO_RETENTION_DEFAULT_DAYS);
    expect(trialVideoRetentionDays(1.5)).toBe(TRIAL_VIDEO_RETENTION_DEFAULT_DAYS);
    expect(trialVideoRetentionDays(14)).toBe(14);
  });
});

describe("clips and stats", () => {
  it("keeps only the featured trialist visible", () => {
    expect(trialKeepTracks("t4")).toEqual(["t4"]);
  });
  it("shows known, confident metrics in catalogue order", () => {
    expect(
      trialVideoStats([
        { metric: "sprints", value: 4, confidence: 0.9 },
        { metric: "distance_m", value: 812, confidence: 0.92 },
        { metric: "top_speed_mps", value: 6.1, confidence: 0.5 },
        { metric: "heart_rate", value: 150, confidence: 0.99 },
      ]).map((m) => m.metric),
    ).toEqual(["distance_m", "sprints"]);
  });
});
