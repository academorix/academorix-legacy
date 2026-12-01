/*
 * How long each short, fixed retention window is (HARDCODED-SCAN-PLAN move 8). One place for the
 * default of every window: the platform settings registry (`retention.*`, operator-only), the
 * services' fallback when settings cannot answer, and the privacy notice's wording all read it, so
 * the notice and the behaviour cannot drift apart. The statutory carve-outs (financial, safeguarding,
 * audit years) and AI usage months stay academy settings with floors (tenancy/settings.ts).
 *
 * `min` and `max` bound what an operator may set: a privacy promise is never shortened or stretched
 * by a typo. A window is whole days.
 *
 * Not here on purpose: staff photo purge (30; the purge schedule stores its due dates, so the
 * number needs its own design), raw match video (30 days), skills-challenge clips (30) and visitor
 * records (30). Their number is also written into versioned consent text and screens
 * (`console.video.privacyNote`, the consent wording), so it changes only with a new consent text
 * version, never from a setting.
 */

export interface RetentionWindow {
  /** What the window is today. The settings default and the service fallback. */
  default: number;
  /** The shortest an operator may set. */
  min: number;
  /** The longest an operator may set. */
  max: number;
}

export const RETENTION_WINDOWS = {
  /**
   * Days within which an account deletion request is fully erased: the promise (identity
   * `account-erase-job.ts` erases 2 days before it, at 28, so retries and subscribers finish in
   * time). Pinned: Legal v2.2 promises "individual deletion within 30 days" (ACA-2557), so it is
   * never lengthened, and the delete-account page, the apps and the emails say 30, so it is never
   * shortened either.
   */
  "retention.account.deletionGraceDays": { default: 30, min: 30, max: 30 },
  /** Days an academy that asked to close can still change its mind (tenancy). */
  "retention.academy.erasureGraceDays": { default: 30, min: 7, max: 90 },
  /**
   * AI drafts, saved prompts, saved conversations and workflow runs, together. DPIA C7
   * (`apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md`) promises 90 days at most, so 90 is both the default
   * and the ceiling (ACA-2709): an operator may shorten it, never lengthen it. A stored value above 90
   * (set before the cap) reads as the default, so the next sweep keeps the 90-day promise.
   */
  "retention.ai.workingCopyDays": { default: 90, min: 7, max: 90 },
  /** An outside-assistant grant, after it expires or is revoked. */
  "retention.connectors.purgeDays": { default: 30, min: 1, max: 90 },
  /** A story after it is posted. */
  "retention.stories.days": { default: 90, min: 1, max: 365 },
  /** OCR fields read from a document. */
  "retention.ocr.fieldDays": { default: 30, min: 1, max: 90 },
  /** Identity-check evidence kept from a provider's webhook. */
  "retention.verification.evidenceDays": { default: 30, min: 1, max: 90 },
  /** A website lead waiting in the CRM queue. */
  "retention.leads.days": { default: 30, min: 1, max: 90 },
} as const satisfies Record<string, RetentionWindow>;

export type RetentionWindowKey = keyof typeof RETENTION_WINDOWS;

export const RETENTION_WINDOW_KEYS = Object.keys(
  RETENTION_WINDOWS,
) as readonly RetentionWindowKey[];

export const isRetentionWindowKey = (v: unknown): v is RetentionWindowKey =>
  typeof v === "string" && Object.hasOwn(RETENTION_WINDOWS, v);

/**
 * The days to use for a window, from a stored value (or anything a settings read returned): a whole
 * number inside [min, max] as stored, else the default. Never throws, so a service can call it on
 * whatever it got.
 */
export function retentionDays(key: RetentionWindowKey, raw: unknown): number {
  const w: RetentionWindow = RETENTION_WINDOWS[key];
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= w.min && n <= w.max ? n : w.default;
}

/** The sentence of a settings validator for a window, in words (empty = fine). */
export function retentionWindowProblem(key: RetentionWindowKey, v: unknown): string | null {
  const w: RetentionWindow = RETENTION_WINDOWS[key];
  return Number.isInteger(v) && Number(v) >= w.min && Number(v) <= w.max
    ? null
    : `Choose a whole number of days from ${w.min} to ${w.max}`;
}
