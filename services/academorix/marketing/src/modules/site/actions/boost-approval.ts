import { createHash } from "node:crypto";

import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import { can } from "../../../../../../platform/service-kit/authz";
import { hasFreshSecondFactor } from "../../../../../../platform/service-kit/step-up";
import type { Caller } from "../../campaigns/services/shared.service";
import type { BoostApprovalWire } from "./wire-boost";

/*
 * Boost approval, round 2 (ACA-1521 s1; CTO ruling 29 Nov: approval follows the approved board). The
 * rule itself is pure (domain `judgeBoostApproval`); this file reads what it needs on the server:
 *
 *   setting   "Require a second approver for boosts" — the Settings Service key
 *             `marketing.boost.requireSecondApprover` (academy scope, off by default, owners and admins
 *             edit it through the settings service, which keeps its history: who and when). Read with
 *             the session's tenant only; a read that fails, or a key the registry doesn't answer yet,
 *             counts as ON (fail closed: two people)
 *   step-up   the session's second factor proved in the last few minutes (lib/step-up.ts, the existing
 *             mechanism: POST /identity/me/step-up or a sign-in with a passkey). Its reference is an
 *             opaque `sup_…` hash of the session and the moment it was proved: never the session id, a
 *             code or a person's detail. The approval's audit entry carries it with the moment and the
 *             way (totp, backup code, passkey or emailed code), and the boost row keeps it for an own
 *             approval, where a unique index spends it once: each own approval needs its own step-up
 */

export const BOOST_SECOND_APPROVER_KEY = "marketing.boost.requireSecondApprover";

/** The academy's "Require a second approver for boosts" (true when it can't be read). */
export async function secondApproverRequired(tenantId: string): Promise<boolean> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "marketing." });
    const entry = entries.find((e) => e.key === BOOST_SECOND_APPROVER_KEY);
    return !(entry && entry.value === false);
  } catch (e) {
    warn("boost approval setting unreadable: a second approver is required", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return true;
  }
}

/** A step-up the caller proved just now, as the audit and the boost row record it. */
export interface StepUpReference {
  /** `sup_` + 32 hex: a hash of the session and the moment, never the session id. */
  id: string;
  /** When the second factor was proved (ISO 8601). */
  at: string;
  /** How: totp · backup_code · passkey · email_code (null when the session didn't say). */
  way: string | null;
}

/** The caller's fresh step-up, or null (none, too old, or a support session: never the member's). */
export function stepUpReference(a: Caller, now = Date.now()): StepUpReference | null {
  if (!hasFreshSecondFactor(a, now) || !a.secondFactorAt) return null;
  const at = new Date(a.secondFactorAt).toISOString();
  const digest = createHash("sha256")
    .update(`boost-approval-step-up:${a.userID}:${a.sessionRef ?? ""}:${at}`)
    .digest("hex");
  return { id: `sup_${digest.slice(0, 32)}`, at, way: a.secondFactor ?? null };
}

/** How boosts are approved in the caller's academy, as this member may act on it. */
export async function boostApprovalOf(a: Caller): Promise<BoostApprovalWire> {
  const required = await secondApproverRequired(a.tenantID);
  return {
    secondApproverRequired: required,
    canSelfApprove: !required && can(a, "marketing.approve", null),
  };
}
