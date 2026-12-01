// Academorix file contract:
// Purpose: settings definitions function, part of the documents module.
// Boundary: what settings-definitions.function declares and nothing the rest of the documents module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { EXPIRY_REMINDER_DAYS } from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * The documents service's settings (spec 049): data and pure validators only (the Settings
 * Service's registry and `pnpm academorix gen settings` import it).
 *
 * `documentExpiry.reminderDays` (ACA-1867, hardcoded-scan move 9a): the days before a document
 * record expires on which its guardians are reminded, `0` for the day it expires. The code's days
 * (30, 14, 7 and 0, `EXPIRY_REMINDER_DAYS`) stay the default and the fallback; an operator may set
 * the platform value and an academy its own. The daily job reads the academy's effective value
 * through `settings.tenantValuesInternal` and `expiryReminderDaysOf` below, so a bad stored value
 * never stops the reminders.
 *
 * The key prefix is `documentExpiry`, not `documents`: `documents.*` belongs to the academorix
 * product (people's document types, commerce's PDF footer) and a prefix has one product (PL-8j).
 */

/** The code's days, widest first: the seed and the fallback of the setting. */
export const DEFAULT_EXPIRY_REMINDER_DAYS: readonly number[] = EXPIRY_REMINDER_DAYS;

/** The most days ahead an academy may ask for, and the most days it may list. */
export const EXPIRY_REMINDER_MAX_DAY = 365;
export const EXPIRY_REMINDER_MAX_COUNT = 6;

const WHOLE_DAYS = /^\d{1,3}$/;

/** What is wrong with a stored list of days (each a whole number of days as text), or null. */
export function expiryReminderDaysError(v: unknown): string | null {
  if (!Array.isArray(v) || v.length === 0) return "Give at least one day";
  if (v.length > EXPIRY_REMINDER_MAX_COUNT) return `Give at most ${EXPIRY_REMINDER_MAX_COUNT} days`;
  const days = v.map((x) => (typeof x === "string" && WHOLE_DAYS.test(x) ? Number(x) : NaN));
  if (days.some((d) => !Number.isInteger(d) || d < 0 || d > EXPIRY_REMINDER_MAX_DAY))
    return `Each day is a whole number from 0 to ${EXPIRY_REMINDER_MAX_DAY}`;
  return new Set(days).size === days.length ? null : "Each day only once";
}

/**
 * The days to remind on, widest first: a valid stored list as it is, anything else (not set, not
 * a list, a day out of range, a repeat) the code's days. Never throws: a bad value must not stop
 * the reminders.
 */
export function expiryReminderDaysOf(v: unknown): readonly number[] {
  if (expiryReminderDaysError(v) !== null) return DEFAULT_EXPIRY_REMINDER_DAYS;
  return (v as string[]).map(Number).sort((a, b) => b - a);
}

export default defineSettings("documents", {
  // The days before a document's expiry on which a guardian is reminded, and `0` for the day it
  // expires. Each day is a whole number of days as text, sent once per day and document.
  "documentExpiry.reminderDays": {
    // `json` holding a list of texts: Ops draws it as a list editor.
    type: "json",
    default: DEFAULT_EXPIRY_REMINDER_DAYS.map(String),
    scopes: ["platform", "tenant"],
    permission: { tenant: "documents.manage" },
    validate: expiryReminderDaysError,
    sensitivity: "public",
    i18n: {
      label: "setting.documentExpiry.reminderDays",
      description: "setting.documentExpiry.reminderDays.description",
    },
    keywords: ["document", "expiry", "reminder", "guardian", "days", "passport", "medical"],
    page: "notifications",
    group: "documentExpiry",
    order: 1,
    surfaces: ["console"],
  },
});
