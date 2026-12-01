/*
 * The two answer purposes of an Oversight visit (BACKEND-BRIEF A13, ACA-878 / IN-14; CTO decision of
 * 26 Nov): `visit_video` (a clip of at most 30 seconds) and `visit_voice_note` (at most 30 seconds).
 * Their own module, pure, so the limits and the scan rule are written once and the Oversight service's
 * recording permits (`services/oversight/oversight/src/modules/answer_media/functions/answer-media.ts`) are checked against them by test.
 *
 * Where they stand: these are NOT client upload purposes of this service. `PURPOSES` in api.ts is the
 * list a member's `requestUpload` accepts, and it does not hold them, so a tenant upload with either is
 * refused as an unknown purpose. A visit's answer belongs to an authority, and an authority is a realm,
 * not a tenant (ADR 0057): every row here is tenant-owned under RLS on `app.tenant_id`, so the bytes are
 * stored once this service takes an owner that is not a tenant (the A1 pattern for forms). Until then
 * Oversight issues the permit (the notice, the setting and the limits below are checked before any
 * recording starts) and nothing is uploaded.
 *
 * The rules, for when the bytes arrive:
 *   - private only: never public, never a derived variant, never signed by `downloadUrl`; the owning
 *     service (Oversight) signs a short link for an official inside reach, every opening audited;
 *   - scanned like any upload (the scan queue, ADR 0004) and refused when the first bytes do not say a
 *     video or audio container (the same families as content-sniff.ts);
 *   - kept the authority's retention (12 months by default, never longer), then deleted with the record.
 */

export const VISIT_VIDEO_PURPOSE = "visit_video";
export const VISIT_VOICE_NOTE_PURPOSE = "visit_voice_note";

export type VisitAnswerPurpose = typeof VISIT_VIDEO_PURPOSE | typeof VISIT_VOICE_NOTE_PURPOSE;

export interface VisitAnswerLimits {
  /** The longest recording, in milliseconds. */
  maxDurationMs: number;
  /** The largest stored file, in bytes. */
  maxBytes: number;
  /** The types a recorder may declare. */
  mimes: readonly string[];
}

/**
 * 30 seconds each. A 30-second 720p H.264 clip at 6 Mbit/s is about 23 MB; a 30-second AAC voice note
 * at 128 kbit/s about 0.5 MB. The caps leave room for a phone's own encoder and no more.
 */
export const VISIT_ANSWER_LIMITS: Readonly<Record<VisitAnswerPurpose, VisitAnswerLimits>> = {
  [VISIT_VIDEO_PURPOSE]: {
    maxDurationMs: 30_000,
    maxBytes: 32 * 1024 * 1024,
    mimes: ["video/mp4", "video/quicktime", "video/webm"],
  },
  [VISIT_VOICE_NOTE_PURPOSE]: {
    maxDurationMs: 30_000,
    maxBytes: 2 * 1024 * 1024,
    mimes: ["audio/mp4", "audio/m4a", "audio/aac", "audio/mpeg", "audio/webm", "audio/ogg"],
  },
};

/** Never public, never a variant, never through `downloadUrl`: the owning service signs the original. */
export const VISIT_ANSWER_STORAGE = {
  public: false,
  variants: false,
  downloadUrl: false,
  scanned: true,
} as const;

export const isVisitAnswerPurpose = (purpose: string): purpose is VisitAnswerPurpose =>
  purpose === VISIT_VIDEO_PURPOSE || purpose === VISIT_VOICE_NOTE_PURPOSE;

export type VisitAnswerProblem = "purpose" | "mime" | "size" | "duration";

/** The first rule a declared recording breaks, or null when it fits its purpose. */
export function visitAnswerProblem(f: {
  purpose: string;
  mime: string;
  sizeBytes: number;
  durationMs: number;
}): VisitAnswerProblem | null {
  if (!isVisitAnswerPurpose(f.purpose)) return "purpose";
  const limits = VISIT_ANSWER_LIMITS[f.purpose];
  if (!limits.mimes.includes(f.mime)) return "mime";
  if (!Number.isInteger(f.sizeBytes) || f.sizeBytes < 1 || f.sizeBytes > limits.maxBytes)
    return "size";
  if (!Number.isInteger(f.durationMs) || f.durationMs < 1 || f.durationMs > limits.maxDurationMs)
    return "duration";
  return null;
}
