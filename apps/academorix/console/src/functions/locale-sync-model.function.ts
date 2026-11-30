/*
 * The locale sync model (spec 049): pure, so `scripts/__tests__/locale-sync.test.mjs` can run it.
 * Extracts overridden user-scope locale/digits from server entries, and computes which
 * fields need to be uploaded when the server has no value for them.
 */

// Type-only import for AcademorixLocale (resolved at build time)
import type { AcademorixLocale } from "@academorix/i18n/definitions";

export interface LocaleSyncState {
  locale?: AcademorixLocale;
  digits?: "latn" | "arab";
}

/** Valid Academorix locales (matches ACADEMORIX_LOCALES definitions) */
const VALID_LOCALES = new Set([
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
  "qaa",
  "qab",
  "qac",
]);
const QA_LOCALES = new Set(["qaa", "qab", "qac"]);

/**
 * Check if a locale string is valid and optionally allow QA locales.
 * Pure function for testability.
 */
function isValidLocale(locale: string, allowQa: boolean): locale is AcademorixLocale {
  if (!VALID_LOCALES.has(locale)) return false;
  if (!allowQa && QA_LOCALES.has(locale)) return false;
  return true;
}

/**
 * Extract locale and digits from user settings entries.
 * Returns a field only when the key is present, overridden, and the value is allowed.
 * Locale must pass validation and not be a QA locale when allowQa is false.
 * Digits must be "latn" or "arab".
 */
export function fromUserEntries(
  entries: readonly { key: string; value: unknown; overridden: boolean }[],
  allowQa: boolean,
): LocaleSyncState {
  const result: LocaleSyncState = {};

  const localeEntry = entries.find((e) => e.key === "appearance.locale");
  if (localeEntry?.overridden && typeof localeEntry.value === "string") {
    const locale = localeEntry.value;
    if (isValidLocale(locale, allowQa)) {
      result.locale = locale;
    }
  }

  const digitsEntry = entries.find((e) => e.key === "appearance.digits");
  if (digitsEntry?.overridden && typeof digitsEntry.value === "string") {
    const digits = digitsEntry.value;
    if (digits === "latn" || digits === "arab") {
      result.digits = digits;
    }
  }

  return result;
}

/**
 * Compute which fields need to be uploaded: a field appears in the result only when
 * the server has no value for it and the local value differs from the default.
 */
export function toWrites(
  local: { locale: string; digits: string },
  server: { locale?: string; digits?: string },
): { key: "appearance.locale" | "appearance.digits"; value: string }[] {
  const writes: { key: "appearance.locale" | "appearance.digits"; value: string }[] = [];

  // Upload locale only if server has no value and local differs from default
  if (!server.locale && local.locale !== "en") {
    writes.push({ key: "appearance.locale", value: local.locale });
  }

  // Upload digits only if server has no value and local differs from default
  if (!server.digits && local.digits !== "latn") {
    writes.push({ key: "appearance.digits", value: local.digits });
  }

  return writes;
}
