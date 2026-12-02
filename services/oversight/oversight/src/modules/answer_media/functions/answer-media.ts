import type { AuditDraft } from "../../audit/functions/audit";

/*
 * Video and voice-note answers of a visit (ACA-878, row IN-14). Built to the CTO decision of 26 Nov:
 *
 *   - behind a per-authority setting, OFF by default until counsel replies (recording another adult);
 *   - a notice before recording: the recorder shows the notice and tells the people present, and the
 *     server issues a recording permit only after it (`permitRefusal`);
 *   - no hidden recording: never on a mystery visit (the client's hint can only refuse, never allow);
 *   - private storage: the files service's purposes `visit_video` / `visit_voice_note` (A13), never
 *     public, never a variant, signed per opening;
 *   - kept 12 months by default, never longer (`retentionMonths` 1 to 12), then deleted with its record.
 *
 * Pure: the rules and the audit lines. The store is answer-media-store.ts, the wire answer-media-api.ts.
 */

/** A literal union (the Encore parser reads it on the wire), the same words as the list below. */
export type AnswerMediaPurpose = "visit_video" | "visit_voice_note";
export const ANSWER_MEDIA_PURPOSES: readonly AnswerMediaPurpose[] = [
  "visit_video",
  "visit_voice_note",
];

export interface AnswerMediaLimits {
  maxDurationMs: number;
  maxBytes: number;
  mimes: string[];
}

/**
 * The limits of each purpose. The same values as the files service's purposes
 * (`services/platform/files/src/modules/files/actions/visit-answer-purpose.ts`); answer-media.test.ts fails when they differ.
 */
export const ANSWER_MEDIA_LIMITS: Readonly<
  Record<AnswerMediaPurpose, Readonly<AnswerMediaLimits>>
> = {
  visit_video: {
    maxDurationMs: 30_000,
    maxBytes: 32 * 1024 * 1024,
    mimes: ["video/mp4", "video/quicktime", "video/webm"],
  },
  visit_voice_note: {
    maxDurationMs: 30_000,
    maxBytes: 2 * 1024 * 1024,
    mimes: ["audio/mp4", "audio/m4a", "audio/aac", "audio/mpeg", "audio/webm", "audio/ogg"],
  },
};

/**
 * The notice's version. The recorder's screen shows the catalogue text `oversight.answerMedia.notice.*`
 * of this version; a change of its words bumps it, and a permit asked with an older version is refused.
 */
export const ANSWER_MEDIA_NOTICE_VERSION = "1";

export const MIN_RETENTION_MONTHS = 1;
export const MAX_RETENTION_MONTHS = 12;

export interface AnswerMediaSettings {
  videoAnswers: boolean;
  voiceAnswers: boolean;
  retentionMonths: number;
}

/** Until the authority's head of licensing changes it: both off, kept 12 months. */
export const DEFAULT_ANSWER_MEDIA_SETTINGS: Readonly<AnswerMediaSettings> = {
  videoAnswers: false,
  voiceAnswers: false,
  retentionMonths: 12,
};

/** A notice older than this no longer covers a recording: show it again. */
export const NOTICE_MAX_AGE_MS = 15 * 60_000;
/** The phone's clock may run this far ahead of the server's. */
export const CLOCK_SKEW_MS = 2 * 60_000;
/** A permit is used within this time or not at all. */
export const PERMIT_TTL_MS = 15 * 60_000;

/** A visit's or an item's reference: code-like, no space. */
export const ANSWER_REF = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

export const isAnswerMediaPurpose = (v: unknown): v is AnswerMediaPurpose =>
  typeof v === "string" && (ANSWER_MEDIA_PURPOSES as readonly string[]).includes(v);

/** The first field of a settings change that breaks the rules, or null. */
export function settingsProblem(s: AnswerMediaSettings): string | null {
  if (typeof s.videoAnswers !== "boolean") return "videoAnswers";
  if (typeof s.voiceAnswers !== "boolean") return "voiceAnswers";
  if (
    !Number.isInteger(s.retentionMonths) ||
    s.retentionMonths < MIN_RETENTION_MONTHS ||
    s.retentionMonths > MAX_RETENTION_MONTHS
  )
    return "retentionMonths";
  return null;
}

export const purposeEnabled = (s: AnswerMediaSettings, purpose: AnswerMediaPurpose): boolean =>
  purpose === "visit_video" ? s.videoAnswers : s.voiceAnswers;

export interface PermitAsk {
  purpose: string;
  academyRef: string;
  visitRef: string;
  itemKey: string;
  notice: { version: string; shownAt: string; toldPresent: boolean };
  /** The phone's hint that this is a mystery visit: it can only refuse a recording. */
  mystery?: boolean;
}

/** Why a permit is refused, as the stable reason and the field; null when it is issued. */
export type PermitRefusal =
  | { reason: "unknown_purpose"; field: "purpose" }
  | { reason: "unsupported_type"; field: "purpose" }
  | { reason: "wrong_kind"; field: "mystery" }
  | { reason: "notice"; field: string }
  | { reason: "invalid_input"; field: string };

/**
 * Pure rule: may this recording start? In order: a known purpose; the authority's setting for it
 * (off by default: `unsupported_type`, the contract's answer while video and voice are not taken);
 * never a mystery visit (no hidden recording); the code-like references; then the notice: this
 * version, the people present told, shown no later than now (with the clock's skew) and no earlier
 * than NOTICE_MAX_AGE_MS ago.
 */
export function permitRefusal(
  ask: PermitAsk,
  settings: AnswerMediaSettings,
  now: Date,
): PermitRefusal | null {
  if (!isAnswerMediaPurpose(ask.purpose)) return { reason: "unknown_purpose", field: "purpose" };
  if (!purposeEnabled(settings, ask.purpose))
    return { reason: "unsupported_type", field: "purpose" };
  if (ask.mystery === true) return { reason: "wrong_kind", field: "mystery" };
  if (typeof ask.visitRef !== "string" || !ANSWER_REF.test(ask.visitRef))
    return { reason: "invalid_input", field: "visitRef" };
  if (typeof ask.itemKey !== "string" || !ANSWER_REF.test(ask.itemKey))
    return { reason: "invalid_input", field: "itemKey" };
  const n = ask.notice;
  if (!n || typeof n !== "object") return { reason: "notice", field: "notice" };
  if (n.version !== ANSWER_MEDIA_NOTICE_VERSION)
    return { reason: "notice", field: "notice.version" };
  if (n.toldPresent !== true) return { reason: "notice", field: "notice.toldPresent" };
  const shown = typeof n.shownAt === "string" ? Date.parse(n.shownAt) : Number.NaN;
  if (Number.isNaN(shown)) return { reason: "notice", field: "notice.shownAt" };
  if (shown > now.getTime() + CLOCK_SKEW_MS) return { reason: "notice", field: "notice.shownAt" };
  if (shown < now.getTime() - NOTICE_MAX_AGE_MS)
    return { reason: "notice", field: "notice.shownAt" };
  return null;
}

/** `at` plus whole calendar months (UTC), clamped to the month's last day. */
export function addMonths(at: Date, months: number): Date {
  const y = at.getUTCFullYear();
  const m = at.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(
      y,
      m,
      Math.min(at.getUTCDate(), last),
      at.getUTCHours(),
      at.getUTCMinutes(),
      at.getUTCSeconds(),
      at.getUTCMilliseconds(),
    ),
  );
}

/** When a recording made at `at` is deleted, under `retentionMonths` (never past 12 months). */
export const retainUntil = (at: Date, retentionMonths: number): Date =>
  addMonths(at, Math.min(Math.max(retentionMonths, MIN_RETENTION_MONTHS), MAX_RETENTION_MONTHS));

type Official = { userId: string; role: string };

const onOff = (v: boolean) => (v ? "on" : "off");

const settingsParams = (s: AnswerMediaSettings) => ({
  video: onOff(s.videoAnswers),
  voice: onOff(s.voiceAnswers),
  months: s.retentionMonths,
});

/**
 * An official holding `oversight.answers.settings` changed the setting (ACA-878): who (the line's actor),
 * when (the line's time), what it is now (`what`) and what it was before (`detail`). Codes and counts
 * only: never a name, a typed reason or a recording.
 */
export function settingsAudit(
  by: Official,
  was: AnswerMediaSettings,
  next: AnswerMediaSettings,
): AuditDraft {
  return {
    actor: { kind: "official", userId: by.userId, role: by.role },
    kind: "settings",
    what: {
      key: "oversight.audit.text.answer_media_settings_changed",
      params: settingsParams(next),
    },
    detail: {
      key: "oversight.audit.text.answer_media_settings_before",
      params: settingsParams(was),
    },
    academy: null,
  };
}

/**
 * A recording was permitted after its notice: the purpose, the academy and the new recording's id (its
 * after; there is no before), never a person, a face or a voice.
 */
export function permitAudit(
  by: Official,
  purpose: AnswerMediaPurpose,
  academyRef: string,
  recordingId: string,
): AuditDraft {
  return {
    actor: { kind: "official", userId: by.userId, role: by.role },
    kind: "answer",
    what: {
      key: "oversight.audit.text.answer_media_permitted",
      params: { purpose, recording: recordingId },
    },
    academy: { kind: "one", academyRef },
  };
}

/** The retention job deleted `count` recordings of an authority. */
export function purgeAudit(count: number): AuditDraft {
  return {
    actor: { kind: "system" },
    kind: "system",
    what: { key: "oversight.audit.text.answer_media_purged", params: { count } },
    academy: null,
  };
}
