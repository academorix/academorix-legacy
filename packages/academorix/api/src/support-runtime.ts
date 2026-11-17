/*
 * The runtime half of the support contract part (spec 046): the constants, the types derived from
 * them and two small helpers. `support.ts` is generated (from
 * tools/scripts/data/contract-parts/support.json) and re-exports this file, so every name is
 * still imported from "./support".
 */

/**
 * Allowed grant durations, hours (criterion 1.1). Owner decision P-11 (2026-11-10): 24 hours by
 * default, 7 days (168 hours) at most.
 */
export const SUPPORT_GRANT_HOURS = [1, 4, 24, 72, 168] as const;
export type SupportGrantHours = (typeof SUPPORT_GRANT_HOURS)[number];

/** The duration a new grant starts with (P-11). */
export const SUPPORT_GRANT_DEFAULT_HOURS: SupportGrantHours = 24;

/** The longest grant (P-11): 7 days. */
export const SUPPORT_GRANT_MAX_HOURS: SupportGrantHours = 168;

/** How a duration reads in the picker: whole days past one day (72 → 3 days), else hours. */
export function supportGrantSpan(hours: number): { unit: "hours" | "days"; count: number } {
  return hours > 24 && hours % 24 === 0
    ? { unit: "days", count: hours / 24 }
    : { unit: "hours", count: hours };
}

export const SUPPORT_REASON_MIN = 10;
export const SUPPORT_REASON_MAX = 500;

/** The data classes a Special Allowance opens (named in the second confirmation, 1.6). */
export const SPECIAL_ALLOWANCE_CLASSES = ["medical", "safeguarding", "clinical_messages"] as const;

/**
 * The stable code of the refusal a sensitive operator write answers without a fresh second
 * factor. The HTTP client's `stepUp` option turns it into the app's confirm dialog and sends the
 * same request again, with the same Idempotency-Key.
 */
export const OPERATOR_STEP_UP_CODE = "operator_step_up_required";

/** The operator session is idle-locked: prove a second factor to continue. */
export const OPERATOR_SESSION_LOCKED_CODE = "operator_session_locked";

/** The operator session passed its maximum age: sign in again. */
export const OPERATOR_SESSION_EXPIRED_CODE = "operator_session_expired";

/** What an operator does with a `country_mismatch` billing review (row 20.17). */
export const COUNTRY_REVIEW_ACTIONS = ["clear", "requote", "set_country"] as const;
export type CountryReviewAction = (typeof COUNTRY_REVIEW_ACTIONS)[number];

export const SUPPORT_TICKET_CATEGORIES = [
  "question",
  "problem",
  "billing",
  "account",
  "feature_request",
  "other",
] as const;
export type SupportTicketCategory = (typeof SUPPORT_TICKET_CATEGORIES)[number];

/** Ticket lifecycle (row 2.50): open → waiting_on_member → resolved → closed (final). */
export const SUPPORT_TICKET_STATUSES = ["open", "waiting_on_member", "resolved", "closed"] as const;
export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number];

/** Server limit on one reply. */
export const SUPPORT_TICKET_MESSAGE_MAX = 5000;

/** Operator roster capabilities (least privilege; none implies another). */
export const OPERATOR_CAPABILITIES = [
  "support",
  "roster",
  "verification_review",
  "releases",
  // Flags (global, per academy, per user), platform-scope settings, the platform banner.
  "platform_config",
  // An academy's plan, trial, credit, founding offer, unpaid hold, billing-country review.
  "billing",
  // The public website's controlled content: promotions, status chips, providers, price catalogue.
  "website",
] as const;
export type OperatorCapability = (typeof OPERATOR_CAPABILITIES)[number];

export const ACADEMY_INVITE_STATUSES = ["open", "redeemed", "revoked", "expired"] as const;
export type AcademyInviteStatus = (typeof ACADEMY_INVITE_STATUSES)[number];

/** Which record a Change history line comes from. */
export const OPERATOR_CHANGE_SOURCES = ["flags", "settings", "platform", "trail"] as const;
export type OperatorChangeSource = (typeof OPERATOR_CHANGE_SOURCES)[number];

/**
 * The Chatwoot custom-attribute allow-list: Intercom's attributes, with the user id sent as the
 * Chatwoot identifier instead. Adding a key is a privacy change (DPO sign-off first).
 */
export const CHATWOOT_ATTRIBUTE_KEYS = [
  "role",
  "academy_id",
  "academy_name",
  "plan",
  "locale",
] as const;
export type ChatwootAttributeKey = (typeof CHATWOOT_ATTRIBUTE_KEYS)[number];

/** The self-hosted Chatwoot in production (UAE). */
export const CHATWOOT_PRODUCTION_ORIGIN = "https://support.academorix.com";

/**
 * The only Chatwoot origins the apps and the server accept: production, or a `support` host under
 * Academorix's own staging domain `academorix.online`. Never an operator-chosen host: the console
 * loads a script from it and the app hands it the member's identity. Keep in step with the
 * `support.chatwoot.baseUrl` validator (services/platform/support/settings.ts).
 */
export const CHATWOOT_ORIGIN_PATTERN =
  /^https:\/\/(?:support\.academorix\.com|support(?:\.[a-z0-9-]+)?\.academorix\.online)$/;

/** The pinned Chatwoot origin (lower case, no trailing slash), or null for anything else. */
export function pinnedChatwootOrigin(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  const origin = url.trim().replace(/\/+$/, "").toLowerCase();
  return CHATWOOT_ORIGIN_PATTERN.test(origin) ? origin : null;
}
