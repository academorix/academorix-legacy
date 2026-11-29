import { uuidv7 } from "@academorix/db";
import { warn } from "encore.dev/log";
import type { Transaction } from "encore.dev/storage/sqldb";

import { db } from "./db";

/*
 * Recording a security event (sign-in by realm, step f; migration 32). No authz imports: Better
 * Auth's hooks (better-auth.ts, security-hooks.ts) record through this too. Best effort: a
 * failure to record never fails what it describes.
 */

export const SECURITY_ACTIONS = [
  "sign_in.succeeded",
  "sign_in.refused",
  "session.revoked",
  "session.ended_by_policy",
  // The member session lock (session-lock.ts): ids and the way only.
  "session.locked",
  "session.unlocked",
  "step_up.succeeded",
  "step_up.failed",
  "passkey.added",
  "passkey.removed",
  // ACA-2707: a passkey ceremony that failed in the browser (the error name only), backup codes
  // (issued, used: never a code) and operator recovery (requested, decided, refused, used, lapsed).
  "passkey.ceremony_failed",
  "backup_codes.issued",
  "backup_code.used",
  "operator_recovery.requested",
  "operator_recovery.approved",
  "operator_recovery.declined",
  "operator_recovery.refused",
  "operator_recovery.used",
  "operator_recovery.lapsed",
  "sso.connection.saved",
  "sso.connection.tested",
  "sso.domain.added",
  "sso.domain.verified",
  "sso.domain.removed",
  "sso.scim.enabled",
  "sso.scim.disabled",
  "sso.sign_in.refused",
  "authority.member.invited",
  "authority.member.joined",
  "authority.member.changed",
  "authority.member.removed",
  "realm_host.session_ended",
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

export async function recordSecurityEvent(e: SecurityEventInput): Promise<void> {
  try {
    await db.exec`
      INSERT INTO security_events (id, action, actor_id, subject_id, realm_kind, realm_id, details)
      VALUES (${uuidv7()}, ${e.action}, ${e.actorId ?? null}, ${e.subjectId ?? null},
        ${e.realm?.kind ?? null}, ${e.realm?.id ?? null}, ${JSON.stringify(cleanDetails(e.details))}::jsonb)`;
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
  await tx.exec`
    INSERT INTO security_events (id, action, actor_id, subject_id, realm_kind, realm_id, details)
    VALUES (${uuidv7()}, ${e.action}, ${e.actorId ?? null}, ${e.subjectId ?? null},
      ${e.realm?.kind ?? null}, ${e.realm?.id ?? null}, ${JSON.stringify(cleanDetails(e.details))}::jsonb)`;
}
