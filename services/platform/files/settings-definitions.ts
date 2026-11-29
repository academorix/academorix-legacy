import { defineSettings } from "@academorix/settings";

/*
 * The files service's settings (spec 049): data and pure validators only (the Settings Service's
 * registry and `pnpm academorix gen settings` import it).
 *
 * `files.cleanup.stuckAttempts` (C-12, owner direction 18 Nov: a policy choice is a setting): the
 * failed attempt at which a waiting bucket removal in `object_cleanup` is audited as stuck
 * (`file.object_cleanup_stuck`) and warned about, once. Platform scope only (Ops): the outbox is
 * one table for every academy, and an academy may not quiet the alert on a file it asked to delete.
 */

/**
 * `files.media.takedownDays` (ACA-893): how long a media library item taken down (by staff, or
 * by a family's consent withdrawal) is kept, hidden, before its objects are deleted. Platform
 * scope only (Ops): it is the files retention window, the same for every academy.
 */
export const DEFAULT_MEDIA_TAKEDOWN_DAYS = 30;
export const MEDIA_TAKEDOWN_DAYS_RANGE = { min: 1, max: 90 } as const;

/** `files.cleanup.stuckAttempts`'s default and bounds. */
export const DEFAULT_CLEANUP_STUCK_ATTEMPTS = 5;
export const CLEANUP_STUCK_ATTEMPTS_RANGE = { min: 2, max: 20 } as const;

export default defineSettings("files", {
  "files.cleanup.stuckAttempts": {
    type: "integer",
    default: DEFAULT_CLEANUP_STUCK_ATTEMPTS,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) &&
      Number(v) >= CLEANUP_STUCK_ATTEMPTS_RANGE.min &&
      Number(v) <= CLEANUP_STUCK_ATTEMPTS_RANGE.max
        ? null
        : "Choose 2 to 20 attempts",
    sensitivity: "public",
    i18n: {
      label: "setting.files.cleanup.stuckAttempts",
      description: "setting.files.cleanup.stuckAttempts.description",
    },
    keywords: ["file", "delete", "cleanup", "stuck", "bucket", "retention"],
    page: "platform",
    group: "retention",
    order: 3,
    ui: { min: CLEANUP_STUCK_ATTEMPTS_RANGE.min, max: CLEANUP_STUCK_ATTEMPTS_RANGE.max },
    surfaces: ["console"],
  },
  "files.media.takedownDays": {
    type: "integer",
    default: DEFAULT_MEDIA_TAKEDOWN_DAYS,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) &&
      Number(v) >= MEDIA_TAKEDOWN_DAYS_RANGE.min &&
      Number(v) <= MEDIA_TAKEDOWN_DAYS_RANGE.max
        ? null
        : "Choose 1 to 90 days",
    sensitivity: "public",
    i18n: {
      label: "setting.files.media.takedownDays",
      description: "setting.files.media.takedownDays.description",
    },
    keywords: ["media", "photo", "take down", "delete", "retention", "consent"],
    page: "platform",
    group: "retention",
    order: 4,
    ui: { min: MEDIA_TAKEDOWN_DAYS_RANGE.min, max: MEDIA_TAKEDOWN_DAYS_RANGE.max },
    surfaces: ["console"],
  },
});
