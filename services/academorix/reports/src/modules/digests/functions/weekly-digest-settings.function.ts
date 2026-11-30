/*
 * The weekly digest's settings (spec 057 V.42), declared by notifications
 * (`notifications.weeklyDigest.*` in platform/notifications/src/modules/notifications/functions/settings-definitions.function.ts) and read by
 * ./weekly-digest.ts. Pure, so a test holds the read to the settings service's prefix rule without
 * Encore.
 */

/**
 * The module prefix the digest reads with: `tenantValuesInternal` takes one segment only
 * (platform/settings/src/modules/settings/functions/module-prefix.function.ts), so the digest takes the whole module and picks its keys.
 */
export const DIGEST_SETTINGS_PREFIX = "notifications.";

/** The keys the digest picks from that module's entries. */
export const DIGEST_SETTING_KEYS = {
  day: "notifications.weeklyDigest.day",
  at: "notifications.weeklyDigest.at",
  assessEveryDays: "notifications.weeklyDigest.assessEveryDays",
} as const;
