import { describe, expect, it } from "vitest";

import { VISIT_ANSWER_LIMITS } from "../../../../../../platform/files/src/modules/files/actions/visit-answer-purpose";
import {
  addMonths,
  ANSWER_MEDIA_LIMITS,
  ANSWER_MEDIA_NOTICE_VERSION,
  ANSWER_MEDIA_PURPOSES,
  DEFAULT_ANSWER_MEDIA_SETTINGS,
  permitAudit,
  permitRefusal,
  purgeAudit,
  retainUntil,
  settingsAudit,
  settingsProblem,
  type PermitAsk,
} from "../functions/answer-media";
import { auditDraftProblem } from "../../audit/functions/audit";

/* Video and voice-note answers (ACA-878, CTO decision of 26 Nov): the pure rules. */

const now = new Date("2026-11-28T10:00:00.000Z");
const on = { videoAnswers: true, voiceAnswers: true, retentionMonths: 12 };
const ask = (over: Partial<PermitAsk> = {}): PermitAsk => ({
  purpose: "visit_video",
  academyRef: "A-1",
  visitRef: "INS-2026-0001",
  itemKey: "core.first_aid_kit",
  notice: {
    version: ANSWER_MEDIA_NOTICE_VERSION,
    shownAt: new Date(now.getTime() - 30_000).toISOString(),
    toldPresent: true,
  },
  ...over,
});

describe("answer media: the setting", () => {
  it("is off for both kinds by default and keeps 12 months", () => {
    expect(DEFAULT_ANSWER_MEDIA_SETTINGS).toEqual({
      videoAnswers: false,
      voiceAnswers: false,
      retentionMonths: 12,
    });
  });

  it("refuses a retention outside 1 to 12 months and non-boolean switches", () => {
    expect(settingsProblem(on)).toBeNull();
    expect(settingsProblem({ ...on, retentionMonths: 1 })).toBeNull();
    expect(settingsProblem({ ...on, retentionMonths: 0 })).toBe("retentionMonths");
    expect(settingsProblem({ ...on, retentionMonths: 13 })).toBe("retentionMonths");
    expect(settingsProblem({ ...on, retentionMonths: 6.5 })).toBe("retentionMonths");
    expect(settingsProblem({ ...on, videoAnswers: "yes" as unknown as boolean })).toBe(
      "videoAnswers",
    );
    expect(settingsProblem({ ...on, voiceAnswers: 1 as unknown as boolean })).toBe("voiceAnswers");
  });
});

describe("answer media: the permit", () => {
  it("is issued after the notice when the kind is on", () => {
    expect(permitRefusal(ask(), on, now)).toBeNull();
    expect(permitRefusal(ask({ purpose: "visit_voice_note" }), on, now)).toBeNull();
  });

  it("is refused while the kind is off (the default), as unsupported_type", () => {
    expect(permitRefusal(ask(), DEFAULT_ANSWER_MEDIA_SETTINGS, now)).toEqual({
      reason: "unsupported_type",
      field: "purpose",
    });
    expect(permitRefusal(ask(), { ...on, videoAnswers: false }, now)?.reason).toBe(
      "unsupported_type",
    );
    expect(
      permitRefusal(ask({ purpose: "visit_voice_note" }), { ...on, voiceAnswers: false }, now)
        ?.reason,
    ).toBe("unsupported_type");
    expect(permitRefusal(ask(), { ...on, voiceAnswers: false }, now)).toBeNull();
  });

  it("refuses an unknown purpose before anything else", () => {
    expect(permitRefusal(ask({ purpose: "photo" }), DEFAULT_ANSWER_MEDIA_SETTINGS, now)).toEqual({
      reason: "unknown_purpose",
      field: "purpose",
    });
  });

  it("never records on a mystery visit: the hint can only refuse", () => {
    expect(permitRefusal(ask({ mystery: true }), on, now)).toEqual({
      reason: "wrong_kind",
      field: "mystery",
    });
    expect(permitRefusal(ask({ mystery: false }), on, now)).toBeNull();
  });

  it("needs this notice version, the people present told and a notice shown in the last 15 minutes", () => {
    const n = ask().notice;
    const r = (notice: PermitAsk["notice"]) => permitRefusal(ask({ notice }), on, now);
    expect(r({ ...n, version: "0" })).toEqual({ reason: "notice", field: "notice.version" });
    expect(r({ ...n, toldPresent: false })).toEqual({
      reason: "notice",
      field: "notice.toldPresent",
    });
    expect(r({ ...n, shownAt: "yesterday" })).toEqual({
      reason: "notice",
      field: "notice.shownAt",
    });
    expect(r({ ...n, shownAt: new Date(now.getTime() - 16 * 60_000).toISOString() })?.reason).toBe(
      "notice",
    );
    expect(r({ ...n, shownAt: new Date(now.getTime() + 3 * 60_000).toISOString() })?.reason).toBe(
      "notice",
    );
    expect(r({ ...n, shownAt: new Date(now.getTime() + 60_000).toISOString() })).toBeNull();
    expect(
      permitRefusal(ask({ notice: undefined as unknown as PermitAsk["notice"] }), on, now),
    ).toEqual({ reason: "notice", field: "notice" });
  });

  it("takes code-like visit and item references only", () => {
    expect(permitRefusal(ask({ visitRef: "a visit" }), on, now)).toEqual({
      reason: "invalid_input",
      field: "visitRef",
    });
    expect(permitRefusal(ask({ itemKey: "" }), on, now)).toEqual({
      reason: "invalid_input",
      field: "itemKey",
    });
  });
});

describe("answer media: retention", () => {
  it("adds calendar months and clamps to the month's last day", () => {
    expect(addMonths(new Date("2026-01-31T08:00:00Z"), 1).toISOString()).toBe(
      "2026-02-28T08:00:00.000Z",
    );
    expect(addMonths(new Date("2026-11-28T10:00:00Z"), 12).toISOString()).toBe(
      "2027-11-28T10:00:00.000Z",
    );
  });

  it("keeps a recording 12 months by default and never longer", () => {
    expect(retainUntil(now, 12).toISOString()).toBe("2027-11-28T10:00:00.000Z");
    expect(retainUntil(now, 3).toISOString()).toBe("2027-02-28T10:00:00.000Z");
    expect(retainUntil(now, 48).toISOString()).toBe("2027-11-28T10:00:00.000Z");
  });
});

describe("answer media: limits and audit lines", () => {
  it("match the files service's visit answer purposes (A13)", () => {
    for (const p of ANSWER_MEDIA_PURPOSES) {
      expect(ANSWER_MEDIA_LIMITS[p].maxDurationMs).toBe(VISIT_ANSWER_LIMITS[p].maxDurationMs);
      expect(ANSWER_MEDIA_LIMITS[p].maxBytes).toBe(VISIT_ANSWER_LIMITS[p].maxBytes);
      expect([...ANSWER_MEDIA_LIMITS[p].mimes]).toEqual([...VISIT_ANSWER_LIMITS[p].mimes]);
    }
    expect(ANSWER_MEDIA_LIMITS.visit_video.maxDurationMs).toBe(30_000);
  });

  it("write valid audit lines that name no person and hold no free text", () => {
    const by = { userId: "usr_0001", role: "head_of_licensing" };
    const lines = [
      settingsAudit(by, DEFAULT_ANSWER_MEDIA_SETTINGS, on),
      permitAudit(
        { userId: "usr_0002", role: "inspector" },
        "visit_voice_note",
        "A-1",
        "0193a1b2-c3d4-7e5f-a6b7-c8d9e0f1a2b3",
      ),
      purgeAudit(3),
    ];
    for (const l of lines) expect(auditDraftProblem(l)).toBeNull();
    expect(lines[0]?.what.params).toEqual({ video: "on", voice: "on", months: 12 });
    expect(lines[1]?.academy).toEqual({ kind: "one", academyRef: "A-1" });
    expect(lines[2]?.actor).toEqual({ kind: "system" });
  });

  it("the settings line keeps who, the before and the after (ACA-878)", () => {
    const by = { userId: "usr_0001", role: "inspector" };
    const was = { videoAnswers: true, voiceAnswers: false, retentionMonths: 6 };
    const next = { videoAnswers: false, voiceAnswers: false, retentionMonths: 3 };
    const line = settingsAudit(by, was, next);
    expect(line.actor).toEqual({ kind: "official", userId: "usr_0001", role: "inspector" });
    expect(line.what).toEqual({
      key: "oversight.audit.text.answer_media_settings_changed",
      params: { video: "off", voice: "off", months: 3 },
    });
    expect(line.detail).toEqual({
      key: "oversight.audit.text.answer_media_settings_before",
      params: { video: "on", voice: "off", months: 6 },
    });
    expect(auditDraftProblem(line)).toBeNull();
  });

  it("the permit line names the recording by id, never a person", () => {
    const id = "0193a1b2-c3d4-7e5f-a6b7-c8d9e0f1a2b3";
    const line = permitAudit({ userId: "usr_0002", role: "inspector" }, "visit_video", "A-1", id);
    expect(line.what.params).toEqual({ purpose: "visit_video", recording: id });
    expect(Object.keys(line.what.params)).not.toContain("name");
    expect(auditDraftProblem(line)).toBeNull();
  });
});
