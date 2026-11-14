import { localDateIn } from "./amounts";
import type { ExtrasMode } from "./booking-policy";

/*
 * Extra sessions, parent authorizations and unit adjustments (spec 058 E.16, E.19). Pure rules;
 * commerce's entitlements sub-domain applies them to rows.
 *
 * An EXTRA is a chargeable attendance (present / late) that no reservation, allowance or credit lot
 * covered. Nothing is ever charged without a recorded parent authorization (AC-02), and the same
 * attendance never charges twice (key `extra:<athlete>:<event>`, AC-03).
 */

export type ExtraStatus =
  | "pending_authorization"
  | "pending_review"
  | "invoiced"
  | "charged"
  | "waived"
  | "blocked"
  | "voided";

export const EXTRA_STATUSES: readonly ExtraStatus[] = [
  "pending_authorization",
  "pending_review",
  "invoiced",
  "charged",
  "waived",
  "blocked",
  "voided",
];

/** Statuses that wait for a person (the Finance > Exceptions queue). */
export const EXTRA_OPEN_STATUSES: readonly ExtraStatus[] = [
  "pending_authorization",
  "pending_review",
];

/**
 * Why an extra needs a second look beyond its status. `academy_paused` (owner decision D6): it
 * would have been invoiced at once, but the academy was paused when the register was marked, so
 * it waits for staff.
 */
export type ExtraFlag = "policy_breach" | "no_payer" | "no_price" | "corrected" | "academy_paused";

export type ExtraDecision = "approve" | "waive" | "void";
export const EXTRA_DECISIONS: readonly ExtraDecision[] = ["approve", "waive", "void"];

/** What a payer agreed to (`extra_authorizations`). The consent text version is recorded. */
export interface ExtraAuthorization {
  id: string;
  /** `session`: this one session. `standing`: any session of the athlete, within the limits. */
  scope: "session" | "standing";
  /** The session a `session` authorization covers (evt_… uuid). */
  eventId: string | null;
  /** Standing: at most this many extras per calendar month; null = no count limit. */
  maxPerMonth: number | null;
  /** Standing: at most this much per calendar month in minor units; null = no money limit. */
  capMinor: number | null;
  revokedAt: string | null;
  /** Extras already charged under this authorization in the attendance's month. */
  usedCount: number;
  usedMinor: number;
}

/** Why an authorization does or doesn't cover an extra; null = it covers it. */
export function authorizationGap(
  a: ExtraAuthorization,
  extra: { eventId: string; amountMinor: number | null },
): string | null {
  if (a.revokedAt) return "revoked";
  if (a.scope === "session") return a.eventId === extra.eventId ? null : "other_session";
  if (a.maxPerMonth !== null && a.usedCount >= a.maxPerMonth) return "count_limit";
  if (a.capMinor !== null) {
    if (extra.amountMinor === null) return "no_price";
    if (a.usedMinor + extra.amountMinor > a.capMinor) return "cap_limit";
  }
  return null;
}

export interface ExtraTreatment {
  status: ExtraStatus;
  flag: ExtraFlag | null;
  /** The authorization that covers it (preauthorized and charged only). */
  authorizationId: string | null;
}

/**
 * What happens to a new extra, by the academy's `extras.mode` (spec 058 §5.5):
 *   preauthorized + a covering authorization → invoiced (one line, charged by the invoice flow)
 *   preauthorized without one                → pending_authorization (the parent is asked)
 *   review                                   → pending_review
 *   strict                                   → pending_review with `policy_breach` (booking should
 *                                              have been refused; a walk-in got in anyway)
 * A missing payer or price always waits for a person, whatever the mode.
 */
export function extraTreatment(input: {
  mode: ExtrasMode;
  payerKnown: boolean;
  amountMinor: number | null;
  eventId: string;
  authorizations: readonly ExtraAuthorization[];
}): ExtraTreatment {
  if (!input.payerKnown)
    return { status: "pending_review", flag: "no_payer", authorizationId: null };
  if (input.mode === "strict")
    return { status: "pending_review", flag: "policy_breach", authorizationId: null };
  if (input.mode === "review")
    return {
      status: "pending_review",
      flag: input.amountMinor === null ? "no_price" : null,
      authorizationId: null,
    };
  const covering = input.authorizations.find(
    (a) => authorizationGap(a, { eventId: input.eventId, amountMinor: input.amountMinor }) === null,
  );
  if (!covering) return { status: "pending_authorization", flag: null, authorizationId: null };
  if (input.amountMinor === null)
    return { status: "pending_review", flag: "no_price", authorizationId: covering.id };
  return { status: "invoiced", flag: null, authorizationId: covering.id };
}

/** Owner decision D7: the refusal a parent gets when approving an extra after its session started. */
export const EXTRA_APPROVAL_AFTER_START =
  "This session has already started, so the academy reviews this extra session instead of asking you. You'll be told if it is charged.";

/**
 * Owner decision D7 (2026-11-14): a parent approves an extra session only BEFORE it starts; after
 * the start it goes to staff review. `sessionStartsAt` is the session's start when known; for an
 * older extra without one, an attendance day before today IN THE ACADEMY'S TIME ZONE counts as
 * started (same day: unknown, allowed). Null = the parent may still approve.
 */
export function parentApprovalBlocker(input: {
  sessionStartsAt: string | null;
  attendedOn: string;
  now: string;
  /** IANA zone of the academy (its billing entity's country). */
  timeZone: string;
}): string | null {
  if (input.sessionStartsAt)
    return Date.parse(input.now) >= Date.parse(input.sessionStartsAt)
      ? EXTRA_APPROVAL_AFTER_START
      : null;
  const today = localDateIn(new Date(input.now), input.timeZone);
  return input.attendedOn < today ? EXTRA_APPROVAL_AFTER_START : null;
}

/**
 * D7 at creation: an extra made at or after its session's start can't be approved by the parent
 * any more, so it goes straight to staff review (and the parent is never asked). Unknown start:
 * as before.
 */
export function askParentForExtra(input: { sessionStartsAt: string | null; now: string }): boolean {
  return !input.sessionStartsAt || Date.parse(input.now) < Date.parse(input.sessionStartsAt);
}

/** A staff decision on an open extra: which statuses accept which decision. */
export function extraDecisionBlocker(status: ExtraStatus, decision: ExtraDecision): string | null {
  const open = EXTRA_OPEN_STATUSES.includes(status);
  if (decision === "void")
    return status === "voided"
      ? "This extra is already voided"
      : status === "charged"
        ? "A charged extra is refunded through its invoice"
        : null;
  if (!open)
    return status === "invoiced" || status === "charged"
      ? "This extra is already invoiced"
      : `This extra is already ${status}`;
  return null;
}

/** The consent text versions are short ids such as `extras-2026-11`; free text is refused. */
export const CONSENT_VERSION = /^[a-z0-9][a-z0-9._-]{1,39}$/;

export function checkAuthorizationInput(input: {
  scope: string;
  eventId?: string | null;
  maxPerMonth?: number | null;
  capMinor?: number | null;
  consentVersion: string;
}): string | null {
  if (input.scope !== "session" && input.scope !== "standing")
    return "scope is session or standing";
  if (!CONSENT_VERSION.test(input.consentVersion))
    return "Record the consent text version the family accepted";
  if (input.scope === "session" && !input.eventId)
    return "A session authorization names the session";
  if (input.scope === "standing" && input.eventId)
    return "A standing authorization doesn't name a session";
  const posInt = (v: number | null | undefined) =>
    v === null || v === undefined || (Number.isSafeInteger(v) && v > 0);
  if (!posInt(input.maxPerMonth)) return "The monthly limit is a whole number above zero";
  if (!posInt(input.capMinor)) return "The monthly cap is a whole number of minor units above zero";
  if (input.scope === "session" && (input.maxPerMonth != null || input.capMinor != null))
    return "A session authorization has no monthly limit";
  return null;
}

// --- unit adjustments and exceptions (E.19) -------------------------------------------------------

/** Most units one adjustment or exception moves — a typo guard, not a business rule. */
export const MAX_ADJUST_UNITS = 200;

/**
 * An admin adjustment: `units` > 0 adds a lot, < 0 removes available units. The reason is
 * mandatory (it goes to the audit log), and removal can't take available below zero — only an
 * exception grant (a separate permission) goes past zero.
 */
export function checkUnitAdjustment(input: {
  units: number;
  reason: string;
  availableUnits: number;
}): string | null {
  if (!Number.isSafeInteger(input.units) || input.units === 0)
    return "Enter a non-zero whole number of sessions";
  if (Math.abs(input.units) > MAX_ADJUST_UNITS)
    return `Adjust at most ${MAX_ADJUST_UNITS} sessions at a time`;
  if (input.reason.trim().length < 5)
    return "Give a reason (at least 5 characters) — it goes in the audit log";
  if (input.units < 0 && input.availableUnits + input.units < 0)
    return "That would take the available sessions below zero";
  return null;
}

/** An exception: a lot of free sessions past what the athlete has paid for; always positive. */
export function checkUnitException(input: {
  units: number;
  reason: string;
  validDays: number;
}): string | null {
  if (!Number.isSafeInteger(input.units) || input.units <= 0)
    return "Enter a whole number of sessions above zero";
  if (input.units > MAX_ADJUST_UNITS) return `Grant at most ${MAX_ADJUST_UNITS} sessions at a time`;
  if (input.reason.trim().length < 5)
    return "Give a reason (at least 5 characters) — it goes in the audit log";
  if (!Number.isSafeInteger(input.validDays) || input.validDays < 1 || input.validDays > 730)
    return "Validity is 1 to 730 days";
  return null;
}
