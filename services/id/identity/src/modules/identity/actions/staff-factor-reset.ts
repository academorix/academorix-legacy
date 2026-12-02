import { fromPublicId, toPublicId, tryFromPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import type { Transaction } from "encore.dev/storage/sqldb";
import { config, iam, support } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { can, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { requireFreshStrongSecondFactor } from "../../../../../../platform/service-kit/step-up";
import { recordAudit } from "../functions/audit-publish.function";
import { unusedBackupCodes } from "./backup-codes";
import { idempotencyStore } from "../../../infra/cache";
import { db } from "../../../database/database";
import { forgetFactorAnswers } from "../services/factor-enforcement.service";
import { sendAuthEmail } from "../services/mailer.service";
import { withUser } from "../services/membership-store.service";
import {
  resetOperatorFactorIn,
  type OperatorFactorResetResult,
} from "../../operator/actions/operator-factor-reset.action";
import {
  recordSecurityEvent,
  recordSecurityEventIn,
  type SecurityAction,
} from "../../security/services/security-events-store.service";
import {
  academyRoleOf,
  callerVerdict,
  enrolUntilAfter,
  holdsOwner,
  isStaffMember,
  reasonOf,
  removedKinds,
  rootPathOf,
  STAFF_RESET_REASON_MAX,
  STAFF_RESET_REASON_MIN,
  targetVerdict,
  type StaffResetRefusal,
  type StaffResetRole,
} from "./staff-factor-reset-rule";

/*
 * "Reset second step" on Staff detail (ACA-2767; rules and the threat model in
 * staff-factor-reset-rule.ts, migration 49).
 *
 *   POST /identity/staff/:userId/second-step/reset   { reason } + Idempotency-Key
 *
 * An owner or admin of the WHOLE academy (`staff.security.reset` at its root, a role-only permission:
 * never a custom role, a single grant or an API key) confirms with a fresh second step of their own
 * (an authenticator code, a backup code or a passkey; never the code emailed to their own address) and
 * types a reason. In one transaction the member's passkeys, authenticator, backup codes, code lockout
 * and every session are removed (the same core as the operator reset, operator-factor-reset.ts) and
 * the membership's set-up window opens for 7 days (`factor_reset_enrol_until`): while it is open and
 * they have no factor, set-up is due at once (`enrolmentDue`, factor-enforcement.ts removes their
 * academy access), so their next sign-in in any app goes to set-up first. The member is
 * emailed after the commit (one "factor removed" mail per kind; delivery never fails the reset).
 *
 * Refused (one value-free answer each, recorded as `member_factor_reset.refused` with the refusal's
 * word only): an API key or a job's AuthData, inside a support session, without the permission at the
 * root, without a fresh strong factor, on yourself, an owner's factors by an admin, the academy's only
 * owner (Ops support recovery), and an account used beyond this academy (another academy, the Ops
 * roster, Oversight: Ops support with a second approver, ACA-2707). A person who is not staff of the
 * caller's active academy is `not_found`, the same answer as no such person: an admin of academy A
 * learns nothing about a member of B. Other academies are told nothing (there are none: refused).
 *
 * Done: `member_factor_reset.done` in the same transaction (the reset never happens unrecorded) and
 * the audit line `member.factor_reset` (actor, member, reason, counts) after it.
 *
 * Behind the platform flag `identity.staffFactorReset` (a kill switch read per request; off in
 * production until the console drawer has its board, ACA-2786 item 2): off, or a store that cannot
 * be read, and the endpoint answers not_found as if it did not exist.
 */

/**
 * The two security events (security-events-store.ts), named once: identity's own table, never audit
 * lines (the audit line is `member.factor_reset`, below).
 */
const RESET_DONE: SecurityAction = "member_factor_reset.done";
const RESET_REFUSED: SecurityAction = "member_factor_reset.refused";

/** The platform flag behind the reset (packages/academorix/api/src/core/flags.ts). */
export const STAFF_RESET_FLAG = "identity.staffFactorReset";

export interface ResetStaffSecondStepRequest {
  /** The staff member (`usr_…`); the academy is the caller's active one, never a parameter. */
  userId: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** Why (5 to 500 characters), shown in the audit log. */
  reason: string;
}

export interface StaffSecondStepResetWire {
  userId: string;
  /** The member's set-up window closes at this time (ISO): their next sign-in sets up a new factor. */
  enrolUntil: string;
}

const REFUSALS: Record<StaffResetRefusal, () => Error> = {
  not_allowed: () =>
    coded.permissionDenied("missing_permission", "missing permission staff.security.reset"),
  support_session: () =>
    coded.permissionDenied(
      "identity_staff_reset_support_session",
      "a second step can't be reset inside a support session",
    ),
  self: () =>
    coded.failedPrecondition(
      "identity_staff_reset_self",
      "you can't reset your own second step here; use Sign-in and security",
    ),
  not_found: () => coded.notFound("identity_staff_member_not_found", "staff member not found"),
  owner_needs_owner: () =>
    coded.permissionDenied(
      "identity_staff_reset_owner_needs_owner",
      "only another owner can reset an owner's second step",
    ),
  sole_owner: () =>
    coded.failedPrecondition(
      "identity_staff_reset_sole_owner",
      "the academy's only owner recovers through Academorix support",
    ),
  account_wide: () =>
    coded.failedPrecondition(
      "identity_staff_reset_account_wide",
      "this account is used beyond this academy; Academorix support resets it with a second approver",
    ),
  nothing_to_reset: () =>
    coded.failedPrecondition(
      "identity_staff_reset_nothing_to_reset",
      "there is no second step to reset",
    ),
};

/** Whether the reset is switched on: only an answer from the flag store is a reading. */
async function readStaffResetFlag(): Promise<boolean> {
  try {
    const answer = await config.platformCapabilityFlag({ key: STAFF_RESET_FLAG });
    return answer.source === "store" && answer.on;
  } catch (e) {
    warn("staff second-step reset: flag unreadable; the endpoint stays dark", {
      error: e instanceof Error ? e.name : "error",
    });
    return false;
  }
}

/**
 * Tell the member, after the reset committed, which kinds of factor were removed (one mail each, in
 * their language). The mailer swallows delivery failures: a reset never fails on email.
 */
async function tellStaffFactorsRemoved(
  userUuid: string,
  result: OperatorFactorResetResult,
  dedupeKey: string,
): Promise<void> {
  const user = await db.queryRow<{ name: string; email: string }>`
    SELECT name, email FROM "user" WHERE id = ${userUuid}`;
  if (!user) return;
  const at = new Date();
  const firstName = user.name.trim().split(/\s+/)[0] || null;
  for (const factor of removedKinds(result))
    await sendAuthEmail({
      to: user.email,
      kind: "factor_removed",
      factor,
      at,
      firstName,
      dedupe: `staff-reset:${dedupeKey}:${factor}`,
    });
}

/**
 * What the endpoint reaches outside its own rules. Tests replace `flag` (the kill switch, in this
 * process only) and `mail` (to see the member's email); nothing else is swapped.
 */
export const staffResetPorts = {
  flag: readStaffResetFlag,
  mail: tellStaffFactorsRemoved,
};

async function refused(
  a: AuthData & { tenantID: string },
  subjectId: string | null,
  refusal: StaffResetRefusal,
): Promise<Error> {
  await recordSecurityEvent({
    action: RESET_REFUSED,
    actorId: a.userID,
    subjectId,
    realm: { kind: "academy", id: a.tenantID },
    details: { reason: refusal },
  });
  return REFUSALS[refusal]();
}

/** Whether the caller's own account has a factor to prove (the strong step-up's "turn one on" hint). */
async function enrolledOf(userUuid: string): Promise<{ enrolled: boolean }> {
  const row = await db.queryRow<{ passkeys: number; totp: boolean | null }>`
    SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${userUuid}) AS passkeys,
           (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${userUuid}) AS totp`;
  return { enrolled: (row?.passkeys ?? 0) > 0 || row?.totp === true };
}

/** The target's memberships, read through their own key of the memberships RLS policy. */
async function membershipFacts(
  target: { uuid: string; id: string },
  tenantUuid: string,
): Promise<{ member: boolean; otherAcademies: number }> {
  return withUser(target.id, async (em) => {
    const rows = await em.execute<{ member: boolean; others: number }[]>(
      `SELECT EXISTS (SELECT 1 FROM memberships
                       WHERE user_id = ?::uuid AND tenant_id = ?::uuid AND status = 'active') AS member,
              (SELECT count(*)::int FROM memberships
                WHERE user_id = ?::uuid AND tenant_id <> ?::uuid AND status <> 'left') AS others`,
      [target.uuid, tenantUuid, target.uuid, tenantUuid],
    );
    return { member: rows[0]?.member === true, otherAcademies: rows[0]?.others ?? 0 };
  });
}

/** On the Ops roster; "unknown" when the roster can't be read (the rule treats it as on it). */
async function rosterOf(userId: string): Promise<boolean | "unknown"> {
  try {
    return (await support.isOperator({ userId })).operator;
  } catch (e) {
    warn("staff second-step reset: roster unavailable; treating the account as account-wide", {
      error: e instanceof Error ? e.name : "error",
    });
    return "unknown";
  }
}

async function factorsOf(userUuid: string): Promise<boolean> {
  const row = await db.queryRow<{ passkeys: number; totp: boolean | null }>`
    SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${userUuid}) AS passkeys,
           (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${userUuid}) AS totp`;
  if ((row?.passkeys ?? 0) > 0 || row?.totp === true) return true;
  return (await unusedBackupCodes(userUuid)) > 0;
}

type Applied =
  | { ok: true; result: OperatorFactorResetResult; enrolUntil: Date }
  | { ok: false; refusal: StaffResetRefusal };

/**
 * The reset inside one transaction: the membership is locked and re-read (still active here, still
 * no other academy), the factors and sessions go, the set-up window opens and the security event is
 * written, or nothing happens.
 */
async function resetIn(
  tx: Transaction,
  a: AuthData & { tenantID: string },
  target: { uuid: string; id: string },
  tenantUuid: string,
  role: StaffResetRole,
): Promise<Applied> {
  // The memberships RLS policy admits the target's own rows for this transaction only.
  await tx.exec`SELECT set_config('app.user_id', ${target.uuid}, true)`;
  const membership = await tx.queryRow<{ id: string }>`
    SELECT id::text AS id FROM memberships
    WHERE user_id = ${target.uuid}::uuid AND tenant_id = ${tenantUuid}::uuid AND status = 'active'
    FOR UPDATE`;
  if (!membership) return { ok: false, refusal: "not_found" };
  const others = await tx.queryRow<{ n: number }>`
    SELECT count(*)::int AS n FROM memberships
    WHERE user_id = ${target.uuid}::uuid AND tenant_id <> ${tenantUuid}::uuid AND status <> 'left'`;
  if ((others?.n ?? 0) > 0) return { ok: false, refusal: "account_wide" };
  const result = await resetOperatorFactorIn(tx, target.uuid);
  // Another reset got there first (the row lock serialises them): nothing was left to remove.
  if (!result.totpRemoved && result.passkeysRemoved === 0 && result.backupCodesRemoved === 0)
    return { ok: false, refusal: "nothing_to_reset" };
  const enrolUntil = enrolUntilAfter(Date.now());
  await tx.exec`
    UPDATE memberships
    SET factor_reset_at = now(), factor_reset_by = ${a.userID},
        factor_reset_enrol_until = ${enrolUntil}
    WHERE id = ${membership.id}::uuid`;
  await recordSecurityEventIn(tx, {
    action: RESET_DONE,
    actorId: a.userID,
    subjectId: target.id,
    realm: { kind: "academy", id: a.tenantID },
    details: {
      role,
      totp: result.totpRemoved,
      passkeys: result.passkeysRemoved,
      backupCodes: result.backupCodesRemoved,
      sessions: result.sessionsEnded,
    },
  });
  return { ok: true, result, enrolUntil };
}

async function applyReset(
  a: AuthData & { tenantID: string },
  target: { uuid: string; id: string },
  tenantUuid: string,
  role: StaffResetRole,
): Promise<Applied> {
  const tx = await db.begin();
  try {
    const applied = await resetIn(tx, a, target, tenantUuid, role);
    if (applied.ok) {
      await tx.commit();
      // No cached "not due" answer of theirs survives the reset on this instance.
      forgetFactorAnswers(target.id);
    } else await tx.rollback();
    return applied;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

/** `POST /identity/staff/:userId/second-step/reset` — see the header. */
export const resetStaffSecondStep = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/identity/staff/:userId/second-step/reset",
  },
  async (req: ResetStaffSecondStepRequest): Promise<StaffSecondStepResetWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(await staffResetPorts.flag()))
        throw coded.notFound("identity_staff_reset_unavailable", "not found");
      const now = Date.now();
      const root = rootPathOf(a.grantedPaths);
      const caller = callerVerdict({
        method: a.method,
        readOnly: a.readOnly === true || !!a.purpose,
        actingFor: !!a.actingFor,
        permitted: !!root && can(a, "staff.security.reset", root),
        role: academyRoleOf(a.grants, root, now),
      });
      if (!caller.ok) throw await refused(a, null, caller.refusal);
      const reason = reasonOf(req.reason);
      if (!reason)
        throw coded.invalidArgument(
          "identity_staff_reset_reason_required",
          `type a reason of ${STAFF_RESET_REASON_MIN} to ${STAFF_RESET_REASON_MAX} characters`,
        );
      // A fresh authenticator code, backup code or passkey of the caller's own: never the emailed code.
      await requireFreshStrongSecondFactor(a, () => enrolledOf(fromPublicId("user", a.userID)));
      const targetUuid = tryFromPublicId("user", req.userId);
      if (!targetUuid) throw await refused(a, null, "not_found");
      const target = { uuid: targetUuid, id: toPublicId("user", targetUuid) };
      if (target.id === a.userID) throw await refused(a, null, "self");
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "resetStaffSecondStep",
          key: req.idempotencyKey,
        },
        async (): Promise<StaffSecondStepResetWire> => {
          const membership = await membershipFacts(target, tenantUuid);
          // Nothing more is read about someone who is not a member here.
          if (!membership.member) throw await refused(a, null, "not_found");
          const { grants } = await iam.resolve({ userID: target.id, tenantID: a.tenantID });
          const owner = holdsOwner(grants, now);
          const [rootOwners, operator, authority, hasFactor] = await Promise.all([
            owner ? iam.rootOwners().then((r) => r.userIds.length) : Promise.resolve(0),
            rosterOf(target.id),
            db.queryRow<{ found: boolean }>`
                SELECT EXISTS (SELECT 1 FROM authority_members WHERE user_id = ${target.id}) AS found`.then(
              (r) => r?.found === true,
            ),
            factorsOf(target.uuid),
          ]);
          const staff = isStaffMember(grants, now);
          const verdict = targetVerdict({
            callerId: a.userID,
            targetId: target.id,
            callerRole: caller.role,
            member: membership.member,
            staff,
            owner,
            rootOwners,
            otherAcademies: membership.otherAcademies,
            operator,
            authority,
            hasFactor,
          });
          if (!verdict.ok) throw await refused(a, staff ? target.id : null, verdict.refusal);
          const applied = await applyReset(a, target, tenantUuid, caller.role);
          if (!applied.ok) throw await refused(a, target.id, applied.refusal);
          try {
            await recordAudit(a, a.tenantID, {
              action: "member.factor_reset",
              scopePath: root ?? "root",
              target: { type: "user", id: target.id },
              changes: [
                {
                  field: "passkeysRemoved",
                  after: String(applied.result.passkeysRemoved),
                  class: "public",
                },
                {
                  field: "totpRemoved",
                  after: String(applied.result.totpRemoved),
                  class: "public",
                },
                {
                  field: "backupCodesRemoved",
                  after: String(applied.result.backupCodesRemoved),
                  class: "public",
                },
                {
                  field: "sessionsEnded",
                  after: String(applied.result.sessionsEnded),
                  class: "public",
                },
                { field: "enrolUntil", after: applied.enrolUntil.toISOString(), class: "public" },
              ],
              reason,
              idempotencyKey: req.idempotencyKey,
              dedupeKey: `member.factor_reset:${target.id}:${applied.enrolUntil.getTime()}`,
            });
          } catch (e) {
            // The reset stands and its security event is already written in its transaction.
            warn("staff second-step reset: audit not published", {
              error: e instanceof Error ? e.name : "error",
            });
          }
          await staffResetPorts.mail(
            target.uuid,
            applied.result,
            `${target.id}:${applied.enrolUntil.getTime()}`,
          );
          return { userId: target.id, enrolUntil: applied.enrolUntil.toISOString() };
        },
      );
    }),
);
