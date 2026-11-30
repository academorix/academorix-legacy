import type { MemberConfig } from "@academorix/api";

/*
 * The academy's own time zone and currency — the one resolver for every "no value on this
 * record" fallback in the console (TASKLIST S.32, S.33). Order:
 *
 *   the record's own value (a facility's zone, an invoice's currency) — the caller passes it
 *   → the academy's settings from the Member Config (`academy.timezone`, `academy.currency`,
 *     or the first currency payments accepts)
 *   → the platform's launch region (UAE) — only before the Member Config has ever loaded.
 *
 * No imports at runtime: `scripts/__tests__/academy-defaults.test.mjs` runs this file directly.
 */

export interface AcademyDefaults {
  /** IANA zone. */
  timezone: string;
  /** ISO 4217 code. */
  currency: string;
}

/** The launch region's values; the server provisions every academy with a real pair. */
export const PLATFORM_DEFAULTS: AcademyDefaults = { timezone: "Asia/Dubai", currency: "AED" };

type Member = Pick<MemberConfig, "academy" | "payments"> | null | undefined;

export function academyDefaults(member: Member): AcademyDefaults {
  const a = member?.academy;
  return {
    timezone: a?.timezone || PLATFORM_DEFAULTS.timezone,
    currency: a?.currency || member?.payments?.currencies[0] || PLATFORM_DEFAULTS.currency,
  };
}
