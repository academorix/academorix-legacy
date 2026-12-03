import { uuidv7 } from "@academorix/db";
import { warn } from "encore.dev/log";
import type { Transaction } from "encore.dev/storage/sqldb";

import { db } from "../../../infra/database";

/*
 * Recording a security event (sign-in by realm, step f; migration 32). No authz imports: Better
 * Auth's hooks (better-auth.ts, security-hooks.ts) record through this too. Best effort: a
 * failure to record never fails what it describes. The one exception is a record that is the
 * condition of what it describes (a break-glass sign-in, org-sso-sign-in.ts): that caller uses
 * `recordSecurityEventOrThrow` and refuses when it can't be written.
 */

export const SECURITY_ACTIONS = [
  "sign_in.succeeded",
  "sign_in.refused",
  // An organization owner's passkey while its single sign-on is required (org-sso-sign-in.ts).
  "sign_in.break_glass",
  // Its owners and admins could not be told (the sign-in still stands): ids and the error's kind.
  "sign_in.break_glass_alert_failed",
  // A guest found holding an owner or admin role could not be flagged in tenancy (still refused).
  "sign_in.guest_role_flag_failed",
  // An organization's owner or admin ended its members' sessions ("Sign everyone out now"):
  // the organization id and the number of sessions ended.
  "organization.sessions_ended",
  "session.revoked",
  "session.ended_by_policy",
  // ACA-2778: the realm in use doesn't accept the session (any host): ids and the reason only.
  "session.realm_sign_in_required",
  // ACA-2783: a spent refresh token was presented again; its family and session were ended (the
  // client word and the token's generation only, never a token).
  "session.refresh_reused",
  // ACA-2769: a session's token was replaced (step-up, academy switch, role change): the reason
  // word only, never a token.
  "session.rotated",
  // The member session lock (session-lock.ts): ids and the way only.
  "session.locked",
  "session.unlocked",
  "step_up.succeeded",
  "step_up.failed",
  // ACA-2901 f4: a member with a passkey or an app confirmed with the emailed code (the surface).
  "step_up.email_code_used",
  "passkey.added",
  "passkey.removed",
  // ACA-2707: a passkey ceremony that failed in the browser (the error name only), backup codes
  // (issued, used: never a code) and operator recovery (requested, decided, refused, used, lapsed).
  "passkey.ceremony_failed",
  // ACA-2765: a passkey ceremony that failed in any app, from the one value-free client report
  // (ceremony, error name, app, host); replaces passkey.ceremony_failed for new rows.
  "passkey.client_failed",
  "backup_codes.issued",
  "backup_code.used",
  // ACA-2764: the person made a new set after a fresh second factor (the old set is void).
  "backup_codes.regenerated",
  "operator_recovery.requested",
  "operator_recovery.approved",
  "operator_recovery.declined",
  "operator_recovery.refused",
  "operator_recovery.used",
  "operator_recovery.lapsed",
  // ACA-2707 wave 0: the requester withdrew a pending request; "Reset second step" on the roster
  // (asked by one roster operator, approved or declined by another, withdrawn, refused, lapsed).
  "operator_recovery.cancelled",
  "operator_factor_reset.requested",
  "operator_factor_reset.approved",
  "operator_factor_reset.declined",
  "operator_factor_reset.cancelled",
  "operator_factor_reset.refused",
  "operator_factor_reset.lapsed",
  // ACA-2767: an academy owner or admin reset a staff member's second step (staff-factor-reset.ts),
  // or was refused (the refusal's word only). Ids and counts; never a reason, factor or code.
  "member_factor_reset.done",
  "member_factor_reset.refused",
  // ACA-2768: a member's self-serve recovery (member-recovery.ts): a code sent, the request opened,
  // the wait shortened by a verified identity, cancelled by "This wasn't me", stopped by a sign-in
  // with a factor, completed (factors cleared), its set-up window closed, refused (the refusal's
  // word). Ids, counts and words; never an address, a code or a token.
  "member_recovery.code_sent",
  "member_recovery.requested",
  "member_recovery.shortened",
  "member_recovery.cancelled",
  "member_recovery.stopped",
  "member_recovery.completed",
  "member_recovery.closed",
  "member_recovery.refused",
  // ACA-2772: the account events that had no security event (account-events.ts). Ids and words
  // only: never an address, a credential id, a code, a device or a place.
  "password.changed",
  "sign_in.password_failed",
  "sign_in.locked",
  "sign_in.new_country",
  "totp.enabled",
  "totp.disabled",
  "email.changed",
  "api_key.created",
  // ACA-2771: the address change before and after it (email-change.ts, email-change-proposal.ts):
  // asked for, proposed by an owner or admin, withdrawn, cancelled, refused (the refusal's word),
  // undone from the previous address; a password change refused (the word). Ids and words only:
  // never an address, a code or a token.
  "email.change_requested",
  "email.change_proposed",
  "email.change_withdrawn",
  "email.change_cancelled",
  "email.change_refused",
  "email.change_undone",
  "password.change_refused",
  // ACA-2770: a device trusted, used to skip a sign-in's second step, refused (the reason word),
  // shown again after it moved on (a copied token), or forgotten (one or all).
  "trusted_device.added",
  "trusted_device.used",
  "trusted_device.refused",
  "trusted_device.reused",
  "trusted_device.forgotten",
  "sso.connection.saved",
  "sso.connection.tested",
  "sso.domain.added",
  "sso.domain.verified",
  "sso.domain.removed",
  // A lapsed domain kept verified so no owner or admin is locked out (sso.ts recheckDomains):
  // the domain and how many people dropping it would lock out.
  "sso.domain.lapse_protected",
  // A protected lapse has lasted 14 days or more: Ops got the high alert (auth realm r4).
  "sso.domain.lapse_escalated",
  "sso.scim.enabled",
  "sso.scim.disabled",
  "sso.sign_in.refused",
  "authority.member.invited",
  "authority.member.joined",
  "authority.member.changed",
  "authority.member.removed",
  // ACA-4044: a pending authority invitation cancelled because its sender or its invitee was removed
  // (authority-members.action.ts): the invitation's id and the reason word only.
  "authority.invitation.cancelled",
  "realm_host.session_ended",
  // ACA-2773: a person's access to an academy ended (removed, left or deprovisioned): the cause and
  // counts only (sessions ended / moved, grants, invites and API keys revoked).
  "academy_access.ended",
  // ACA-2774: an ownership transfer on the accounts it touches (ownership-change.ts): offered by this
  // account, handed over from it, received by it. The transfer's id only. An owner grant given or
  // removed on the ordinary grant paths: received by, or removed from, this account, or the owners of
  // an academy it owns changed. The grant's id and the change only.
  "ownership.offered",
  "ownership.handed_over",
  "ownership.received",
  "ownership.removed",
  "ownership.owners_changed",
  // ACA-2776: a guardian helped a minor back into their own login (athlete-login-help.ts), on the
  // athlete's account (the guardian is the actor), or was refused (the refusal's word). Counts and
  // the channel word only: never an address, a number or a credential id.
  "athlete_login.helped",
  "athlete_login.help_refused",
  // ACA-2777: duplicate accounts merged (account-merge.ts, account-merge-ops.ts, account-merge-store.ts):
  // the person's own merge started and B proved, an Ops-assisted one requested, approved, declined,
  // cancelled or lapsed, a merge done (on both accounts) and a refusal (its word). The merge's id,
  // the other account's id and words only: never an address, a ticket or an operator's reason.
  "account_merge.started",
  "account_merge.proved",
  "account_merge.requested",
  "account_merge.approved",
  "account_merge.declined",
  "account_merge.cancelled",
  "account_merge.lapsed",
  "account_merge.done",
  "account_merge.refused",
  // ACA-2919 kill switch: an operator paused the revoked-before check (it turns back on by itself
  // after 60 minutes) or ended the pause sooner. The pause's id and the minutes only.
  "token_revocation_check.paused",
  "token_revocation_check.resumed",
] as const;
export type SecurityAction = (typeof SECURITY_ACTIONS)[number];

/** Words and counts only: a details value that is not one is dropped. */
const SAFE_VALUE = /^[A-Za-z0-9_.:-]{0,64}$/;

export interface SecurityEventInput {
  action: SecurityAction;
  actorId?: string | null;
  subjectId?: string | null;
  realm?: { kind: string; id: string | null } | null;
  details?: Record<string, string | number | boolean | null>;
}

export function cleanDetails(d: SecurityEventInput["details"] = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d).slice(0, 12)) {
    if (!SAFE_VALUE.test(k)) continue;
    if (typeof v === "number" || typeof v === "boolean" || v === null) out[k] = v;
    else if (typeof v === "string" && SAFE_VALUE.test(v)) out[k] = v;
  }
  return out;
}

/** Write the event, or throw: for a record that must exist before what it describes happens. */
export async function recordSecurityEventOrThrow(e: SecurityEventInput): Promise<void> {
  // The details are bound as text and parsed by Postgres, as profile.ts does for the avatar: JSON
  // text bound straight to a jsonb parameter is stored as a jsonb STRING, so `details->>'reason'`
  // finds nothing (ACA-2640). Rows written that way are read by security-event-details.ts.
  const details = JSON.stringify(cleanDetails(e.details));
  await db.exec`
    INSERT INTO security_events (id, action, actor_id, subject_id, realm_kind, realm_id, details)
    VALUES (${uuidv7()}, ${e.action}, ${e.actorId ?? null}, ${e.subjectId ?? null},
      ${e.realm?.kind ?? null}, ${e.realm?.id ?? null}, ${details}::text::jsonb)`;
}

export async function recordSecurityEvent(e: SecurityEventInput): Promise<void> {
  try {
    await recordSecurityEventOrThrow(e);
  } catch (err) {
    warn("security event not recorded", {
      action: e.action,
      error: err instanceof Error ? err.name : "error",
    });
  }
}

/**
 * One event written INSIDE the caller's transaction (ACA-2707 D4: spending an approved recovery and
 * its `operator_recovery.used` row commit or roll back together). Unlike `recordSecurityEvent` a
 * failure throws, so the caller's transaction rolls back rather than spending without a record.
 */
export async function recordSecurityEventIn(tx: Transaction, e: SecurityEventInput): Promise<void> {
  // Bound as text and parsed by Postgres, as recordSecurityEventOrThrow does: JSON text bound
  // straight to a jsonb parameter is stored as a jsonb STRING (ACA-2640).
  const details = JSON.stringify(cleanDetails(e.details));
  await tx.exec`
    INSERT INTO security_events (id, action, actor_id, subject_id, realm_kind, realm_id, details)
    VALUES (${uuidv7()}, ${e.action}, ${e.actorId ?? null}, ${e.subjectId ?? null},
      ${e.realm?.kind ?? null}, ${e.realm?.id ?? null}, ${details}::text::jsonb)`;
}
