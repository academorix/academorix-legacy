import type { AuditAction } from "@academorix/audit";
import type { AccountChange } from "@academorix/emails";

import type { SecurityAction } from "../../security/services/security-events-store.service";

/*
 * ACA-2772: the ONE table of account events. Every change to how an account is reached (its
 * password, address, factors, sessions, keys, recovery) and every sign-in fact worth telling has a
 * row here saying what it leaves behind:
 *
 *   email      the security mail the person gets (`account_change` names the change, the time, the
 *              device label and the coarse place, with "This wasn't me" → recovery), or null
 *   push       whether the person's devices also get a value-free push
 *   security   the identity security event (ids and words only, security-events-store.ts)
 *   audit      the audit action written for every academy the account is an active member of
 *              (ids and the event word only), or null where none is right
 *   trail      whether an operator's own change also goes to the operator trail (support)
 *   by         who writes what: "dispatcher" (account-change.ts `recordAccountChange`) writes it;
 *              "caller" means the named file already writes it inside its own transaction or with
 *              the caller's academy (an API key's academy, a recovery's spend), and the dispatcher
 *              must not write it a second time
 *   wiredIn    the files that raise the event (a test reads them)
 *
 * Pure (types only): read by the dispatcher, its tests and the docs. Events are value-free: no
 * address, no credential id, no code, no device or place in an event or an audit row (the email
 * alone names the device and the place, to the account's own address).
 */

export type AccountEmail =
  | { kind: "account_change"; change: AccountChange }
  | { kind: "sign_in_attempts" };

export interface AccountEventSpec {
  email: AccountEmail | null;
  push: boolean;
  security: SecurityAction;
  audit: AuditAction | null;
  trail: boolean;
  by: { security: "dispatcher" | "caller"; audit: "dispatcher" | "caller" };
  /** Identity files (relative to the service) that raise it; empty only for an event raised by a later piece. */
  wiredIn: readonly string[];
}

const change = (c: AccountChange): AccountEmail => ({ kind: "account_change", change: c });
const OURS = { security: "dispatcher", audit: "dispatcher" } as const;

export const ACCOUNT_EVENTS = {
  "password.changed": {
    email: change("password_changed"),
    push: true,
    security: "password.changed",
    audit: "account.password_changed",
    trail: true,
    by: OURS,
    // Signed in (Better Auth /change-password) and from a reset link (onPasswordReset).
    wiredIn: ["security-hooks.ts", "better-auth.ts"],
  },
  "sign_in.password_failed": {
    email: null,
    push: false,
    security: "sign_in.password_failed",
    audit: "account.sign_in_failed",
    trail: false,
    by: OURS,
    wiredIn: ["sign-in-lockout.ts"],
  },
  "sign_in.locked": {
    email: { kind: "sign_in_attempts" },
    push: false,
    security: "sign_in.locked",
    audit: "account.sign_in_locked",
    trail: false,
    by: OURS,
    wiredIn: ["sign-in-lockout.ts"],
  },
  "sign_in.new_country": {
    email: change("new_country"),
    push: true,
    security: "sign_in.new_country",
    audit: "account.new_country",
    trail: true,
    by: OURS,
    wiredIn: ["sign-in-country.ts"],
  },
  "totp.enabled": {
    email: change("totp_on"),
    push: true,
    security: "totp.enabled",
    audit: "account.factor_added",
    trail: true,
    by: OURS,
    wiredIn: ["backup-codes-plugin.ts"],
  },
  "totp.disabled": {
    email: change("totp_off"),
    push: true,
    security: "totp.disabled",
    audit: "account.factor_removed",
    trail: true,
    by: OURS,
    wiredIn: ["security-hooks.ts"],
  },
  "passkey.added": {
    email: change("passkey_added"),
    push: true,
    security: "passkey.added",
    audit: "account.factor_added",
    trail: true,
    by: OURS,
    wiredIn: ["security-hooks.ts"],
  },
  "passkey.removed": {
    email: change("passkey_removed"),
    push: true,
    security: "passkey.removed",
    audit: "account.factor_removed",
    trail: true,
    by: OURS,
    wiredIn: ["security-hooks.ts"],
  },
  "backup_codes.regenerated": {
    email: change("backup_codes_regenerated"),
    push: false,
    security: "backup_codes.issued",
    audit: "account.backup_codes_regenerated",
    trail: true,
    by: OURS,
    wiredIn: ["backup-codes-plugin.ts"],
  },
  "email.changed": {
    email: change("email_changed"),
    push: true,
    security: "email.changed",
    audit: "account.email_changed",
    trail: true,
    by: OURS,
    // Raised by the change-email flow (ACA-2771, email-change.ts): on the confirmed change it tells the
    // new address and the previous one, which gets the 7-day undo link (`recordAccountChange({
    // previousEmail, undoUrl })`), and again when "This wasn't me" puts the previous address back.
    wiredIn: ["email-change.ts"],
  },
  "api_key.created": {
    email: change("api_key_created"),
    push: true,
    security: "api_key.created",
    // The key belongs to an academy: api-keys.ts writes `api_key.created` in THAT academy's log.
    audit: "api_key.created",
    trail: false,
    by: { security: "dispatcher", audit: "caller" },
    wiredIn: ["api-keys.ts"],
  },
  "session.revoked": {
    email: change("session_revoked"),
    push: false,
    security: "session.revoked",
    audit: "account.session_revoked",
    trail: true,
    by: OURS,
    // Revoking a session, other sessions or all of them; signing out is not a change (no mail).
    wiredIn: ["security-hooks.ts"],
  },
  "recovery.started": {
    email: change("recovery_started"),
    push: true,
    // Recorded with the request itself (operator-recovery.ts).
    security: "operator_recovery.requested",
    audit: "account.recovery_started",
    trail: true,
    by: { security: "caller", audit: "dispatcher" },
    wiredIn: ["operator-recovery.ts"],
  },
  "recovery.finished": {
    email: change("recovery_finished"),
    push: true,
    // Recorded in the transaction that spends the approved recovery (operator-recovery-store.ts).
    security: "operator_recovery.used",
    audit: "account.recovery_finished",
    trail: true,
    by: { security: "caller", audit: "dispatcher" },
    wiredIn: ["backup-codes-plugin.ts"],
  },
  // ACA-2774: an ownership transfer, on the accounts it touches (ownership-change.ts, called by iam
  // ownership-transfer.ts and tenancy org-ownership-transfer.ts). The audit line is the caller's, in
  // the academy the ownership belongs to (every academy of an organization).
  "ownership.offered": {
    email: change("ownership_offered"),
    push: false,
    security: "ownership.offered",
    audit: "ownership.offered",
    trail: false,
    by: { security: "dispatcher", audit: "caller" },
    wiredIn: ["ownership-change.ts"],
  },
  "ownership.handed_over": {
    email: change("ownership_handed_over"),
    push: true,
    security: "ownership.handed_over",
    audit: "ownership.accepted",
    trail: false,
    by: { security: "dispatcher", audit: "caller" },
    wiredIn: ["ownership-change.ts"],
  },
  "ownership.received": {
    email: change("ownership_received"),
    push: true,
    security: "ownership.received",
    audit: "ownership.accepted",
    trail: false,
    by: { security: "dispatcher", audit: "caller" },
    wiredIn: ["ownership-change.ts"],
  },
  // ACA-2774: an owner grant given or removed on iam's ordinary grant paths (api.ts, through
  // ownership-change.ts): the person whose owner role was taken away, and every other owner of the
  // academy when its owners change. iam writes the grant.given / grant.revoked audit line.
  "ownership.removed": {
    email: change("ownership_removed"),
    push: true,
    security: "ownership.removed",
    audit: "grant.revoked",
    trail: false,
    by: { security: "dispatcher", audit: "caller" },
    wiredIn: ["ownership-change.ts"],
  },
  "ownership.owners_changed": {
    email: change("ownership_owners_changed"),
    push: true,
    security: "ownership.owners_changed",
    audit: null,
    trail: false,
    by: { security: "dispatcher", audit: "caller" },
    wiredIn: ["ownership-change.ts"],
  },
  // ACA-2777: duplicate accounts merged. An Ops-assisted merge asked for (each of the two accounts is
  // told, in its own academies, with 3 days to stop it) or stopped; a merge done (the kept account,
  // at its primary address and at the address that became its alias; its academies now include the
  // merged account's). The security events are written by the merge's own files (the merge's id and
  // the other account's id); the merged account's own audit line is the store's (its academies).
  "merge.requested": {
    email: change("merge_requested"),
    push: true,
    security: "account_merge.requested",
    audit: "account.merge_requested",
    trail: false,
    by: { security: "caller", audit: "dispatcher" },
    wiredIn: ["account-merge-ops.ts"],
  },
  "merge.cancelled": {
    email: change("merge_cancelled"),
    push: false,
    security: "account_merge.cancelled",
    audit: "account.merge_cancelled",
    trail: false,
    by: { security: "caller", audit: "dispatcher" },
    // Through `tellCancelled`, also for an operator's cancel and the sweep (account-merge-ops.ts).
    wiredIn: ["account-merge.ts"],
  },
  "merge.done": {
    email: change("accounts_merged"),
    push: true,
    security: "account_merge.done",
    audit: "account.merged",
    trail: false,
    by: { security: "caller", audit: "dispatcher" },
    wiredIn: ["account-merge-store.ts"],
  },
} as const satisfies Record<string, AccountEventSpec>;

export type AccountEventKey = keyof typeof ACCOUNT_EVENTS;
/** Pure: whether a word names an event in the table. */
export function isAccountEventKey(key: string): key is AccountEventKey {
  return Object.hasOwn(ACCOUNT_EVENTS, key);
}

export const ACCOUNT_EVENT_KEYS: readonly AccountEventKey[] =
  Object.keys(ACCOUNT_EVENTS).filter(isAccountEventKey);

/** Pure: the row for one event. */
export function accountEvent(key: AccountEventKey): AccountEventSpec {
  return ACCOUNT_EVENTS[key];
}

/**
 * An operator's own step-up is told elsewhere and listed here so the table is the whole picture:
 * step-up.ts `auditStepUp` writes `step_up.confirmed` in the active academy's log and the operator
 * trail (`operator.step_up`, ACA-2769), step-up.ts and step-up-passkey.ts the `step_up.succeeded`
 * event. No email, no push: the operator is looking at the screen that asked.
 */
export const OPERATOR_STEP_UP = {
  email: null,
  push: false,
  security: "step_up.succeeded",
  audit: "step_up.confirmed",
  trail: true,
  by: { security: "caller", audit: "caller" },
  wiredIn: ["step-up.ts", "step-up-passkey.ts"],
} as const satisfies AccountEventSpec;

/**
 * Pure: the stored key for one change of one account, so a retried hook or two instances tell it
 * once. The account is part of it: a change's own key can be the clock alone (a lockout window, a
 * try's number in it, a minute), and the same key on another account is that account's own change,
 * never "told already" (else one account's change would silence every other's in that window).
 */
export function changeDedupe(userUuid: string, key: AccountEventKey, dedupe: string): string {
  return `${userUuid}:${key}:${dedupe}`;
}

/** An ISO 3166 alpha-2 code, or null (no edge, unknown "XX", Tor "T1", anything else). */
export function countryCode(raw: string | null | undefined): string | null {
  const code = raw?.trim().toUpperCase();
  if (!code || !/^[A-Z]{2}$/.test(code) || code === "XX" || code === "T1") return null;
  return code;
}

/**
 * Pure: whether a sign-in from `code` is from a new country for the account: only with a known
 * code, only when it is not among the countries already seen, and never for the first country an
 * account is seen in (sign-up, the first sign-in: nothing to compare with).
 */
export function isNewCountry(
  code: string | null,
  seenBefore: number,
  alreadyKnown: boolean,
): boolean {
  return code !== null && seenBefore > 0 && !alreadyKnown;
}
