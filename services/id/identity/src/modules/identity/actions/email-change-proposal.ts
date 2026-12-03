import { fromPublicId, toPublicId, tryFromPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { iam } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { can, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { hit, type RateLimitRule } from "../../../../../../platform/service-kit/rate-limit";
import { requireFresh } from "../../../../../../platform/service-kit/step-up";
import { enrolledOf, requireAccountChanges } from "./account-changes-flag";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore, signupAttempts } from "../../../infra/cache";
import { db } from "../../../database/database";
import { academyNameOf, startEmailChange } from "./email-change";
import {
  cleanNewEmail,
  proposeCallerVerdict,
  proposeTargetVerdict,
  type ProposeCallerVerdict,
  type ProposeRefusal,
} from "./email-change-rule";
import { ssoOwnsAddress } from "./email-change-store";
import { withUser } from "../services/membership-store.service";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { academyRoleOf, holdsOwner, isStaffMember, rootPathOf } from "./staff-factor-reset-rule";

/*
 * An owner or admin proposes a staff member's new address (ACA-2771; the rules and the threat model:
 * email-change-rule.ts). Never set silently: the staff member confirms it themselves, signed in, with
 * the code mailed to the NEW address and a fresh second step of their own (email-change.ts
 * `confirmMyEmail`); until then nothing changes.
 *
 *   POST   /identity/staff/:userId/email/propose    { newEmail } + Idempotency-Key
 *   GET    /identity/staff/:userId/email/proposal   this academy's waiting proposal, or none
 *   DELETE /identity/staff/:userId/email/proposal   withdraw this academy's waiting proposal
 *
 * Who: an owner or admin of the WHOLE academy (`staff.email.propose` at its root, a role-only
 * permission: never a custom role, a single grant or an API key), with a fresh second step of their
 * own to propose; never in a support session; never their own address (Sign-in and security); an
 * admin never an owner's. Whom: a staff member of the caller's active academy; anyone else is
 * not_found, the same answer as no such person (an admin of academy A learns nothing about a member of
 * B). An address a single sign-on owns (the member's or the new one) is refused. An address already
 * on another account answers exactly like a free one; that account's owner is told; no code goes out.
 *
 * Recorded: `email.change_proposed` / `email.change_withdrawn` (ids and words; refusals as
 * `email.change_refused` with the refusal's word) and the academy's audit line
 * `member.email_change_proposed` / `member.email_change_withdrawn` (the member's id; never an address).
 * Behind `identity.accountChanges` (account-changes-flag.ts).
 */

/** Proposals per owner or admin: twenty an hour. */
export const EMAIL_PROPOSE_LIMIT: RateLimitRule = {
  bucket: "email-propose",
  max: 20,
  windowMs: 60 * 60_000,
};

const REFUSALS: Record<ProposeRefusal, () => Error> = {
  not_allowed: () =>
    coded.permissionDenied("missing_permission", "missing permission staff.email.propose"),
  support_session: () =>
    coded.permissionDenied(
      "identity_not_available_in_support_session",
      "not available in a support session",
    ),
  self: () =>
    coded.failedPrecondition(
      "identity_email_propose_self",
      "change your own address in Sign-in and security",
    ),
  not_found: () => coded.notFound("identity_staff_member_not_found", "staff member not found"),
  owner_needs_owner: () =>
    coded.permissionDenied(
      "identity_email_propose_owner_needs_owner",
      "only another owner can propose an owner's new address",
    ),
};

async function refused(
  a: AuthData & { tenantID: string },
  subjectId: string | null,
  refusal: ProposeRefusal | "sso",
): Promise<Error> {
  await recordSecurityEvent({
    action: "email.change_refused",
    actorId: a.userID,
    subjectId,
    realm: { kind: "academy", id: a.tenantID },
    details: { reason: refusal, via: "proposal" },
  });
  if (refusal === "sso")
    return coded.failedPrecondition(
      "identity_email_managed_by_sso",
      "this address is managed by your organization's single sign-on; change it there",
    );
  return REFUSALS[refusal]();
}

/** The caller's verdict from AuthData only (before anything is read about anyone). */
function callerOf(a: AuthData & { tenantID: string }): {
  verdict: ProposeCallerVerdict;
  root: string | null;
} {
  const root = rootPathOf(a.grantedPaths);
  return {
    root,
    verdict: proposeCallerVerdict({
      method: a.method,
      readOnly: a.readOnly === true || !!a.purpose,
      actingFor: !!a.actingFor,
      permitted: !!root && can(a, "staff.email.propose", root),
      role: academyRoleOf(a.grants, root, Date.now()),
    }),
  };
}

/** The target in the caller's academy, or a refusal; nothing more is read about a non-member. */
async function targetIn(
  a: AuthData & { tenantID: string },
  callerRole: "owner" | "admin",
  rawUserId: string,
): Promise<{ uuid: string; id: string }> {
  const uuid = tryFromPublicId("user", rawUserId);
  if (!uuid) throw await refused(a, null, "not_found");
  const target = { uuid, id: toPublicId("user", uuid) };
  if (target.id === a.userID) throw await refused(a, null, "self");
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const member = await withUser(target.id, async (em) => {
    const rows = await em.execute<{ member: boolean }[]>(
      `SELECT EXISTS (SELECT 1 FROM memberships
                       WHERE user_id = ?::uuid AND tenant_id = ?::uuid AND status = 'active') AS member`,
      [target.uuid, tenantUuid],
    );
    return rows[0]?.member === true;
  });
  if (!member) throw await refused(a, null, "not_found");
  const now = Date.now();
  const { grants } = await iam.resolve({ userID: target.id, tenantID: a.tenantID });
  const staff = isStaffMember(grants, now);
  const verdict = proposeTargetVerdict({
    callerId: a.userID,
    targetId: target.id,
    callerRole,
    member,
    staff,
    owner: holdsOwner(grants, now),
  });
  if (!verdict.ok) throw await refused(a, staff ? target.id : null, verdict.refusal);
  return target;
}

export interface ProposeStaffEmailRequest {
  /** The staff member (`usr_…`); the academy is the caller's active one, never a parameter. */
  userId: string;
  idempotencyKey: Header<"Idempotency-Key">;
  newEmail: string;
}

export interface StaffEmailProposalWire {
  userId: string;
  /** The proposal (and its code) stops working at this time (ISO). */
  expiresAt: string;
}

/** `POST /identity/staff/:userId/email/propose` — see the header. */
export const proposeStaffEmail = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/identity/staff/:userId/email/propose",
  },
  async (req: ProposeStaffEmailRequest): Promise<StaffEmailProposalWire> =>
    guard(async () => {
      await requireAccountChanges();
      const a = tenantCaller();
      const { verdict } = callerOf(a);
      if (!verdict.ok) throw await refused(a, null, verdict.refusal);
      const newEmail = cleanNewEmail(req.newEmail);
      if (!newEmail)
        throw coded.invalidArgument("identity_email_invalid", "enter a valid email address");
      await requireFresh(a, "standard", {
        enrolled: () => enrolledOf(fromPublicId("user", a.userID)),
      });
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `proposeStaffEmail:${req.userId}`,
          key: req.idempotencyKey,
        },
        async (): Promise<StaffEmailProposalWire> => {
          await hit(signupAttempts, EMAIL_PROPOSE_LIMIT, a.userID);
          const target = await targetIn(a, verdict.role, req.userId);
          const user = await db.queryRow<{ email: string; name: string; locale: string | null }>`
            SELECT email, name, locale FROM "user" WHERE id = ${target.uuid}`;
          if (!user) throw await refused(a, null, "not_found");
          if (user.email.toLowerCase() === newEmail)
            throw coded.invalidArgument("identity_email_same", "that is already their address");
          if ((await ssoOwnsAddress(user.email)) || (await ssoOwnsAddress(newEmail)))
            throw await refused(a, target.id, "sso");
          const started = await startEmailChange({
            userUuid: target.uuid,
            newEmail,
            kind: "proposal",
            proposedBy: a.userID,
            proposedTenantUuid: fromPublicId("tenant", a.tenantID),
            academyName: await academyNameOf(a.tenantID),
            locale: user.locale,
            firstName: user.name.trim().split(/\s+/)[0] || null,
          });
          await recordSecurityEvent({
            action: "email.change_proposed",
            actorId: a.userID,
            subjectId: target.id,
            realm: { kind: "academy", id: a.tenantID },
          });
          await recordAudit(a, a.tenantID, {
            action: "member.email_change_proposed",
            scopePath: rootPathOf(a.grantedPaths) ?? "root",
            target: { type: "user", id: target.id },
            changes: [
              { field: "expiresAt", after: started.expiresAt.toISOString(), class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
            dedupeKey: `member.email_change_proposed:${started.id}`,
          });
          return { userId: target.id, expiresAt: started.expiresAt.toISOString() };
        },
      );
    }),
);

export interface StaffEmailProposalStatusWire {
  /** This academy's waiting proposal for the member, or null. */
  pending: { newEmail: string; proposedAt: string; expiresAt: string } | null;
}

/** `GET /identity/staff/:userId/email/proposal` — see the header. */
export const staffEmailProposal = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/identity/staff/:userId/email/proposal",
  },
  async (req: { userId: string }): Promise<StaffEmailProposalStatusWire> =>
    guard(async () => {
      await requireAccountChanges();
      const a = tenantCaller();
      const { verdict } = callerOf(a);
      if (!verdict.ok) throw REFUSALS[verdict.refusal]();
      const target = await targetIn(a, verdict.role, req.userId);
      const row = await db.queryRow<{ newEmail: string; createdAt: Date; expiresAt: Date }>`
        SELECT new_email AS "newEmail", created_at AS "createdAt", code_expires_at AS "expiresAt"
        FROM email_changes
        WHERE user_id = ${target.uuid} AND status = 'pending'
          AND proposed_tenant_id = ${fromPublicId("tenant", a.tenantID)}::uuid
          AND code_expires_at > now()`;
      return {
        pending: row
          ? {
              newEmail: row.newEmail,
              proposedAt: row.createdAt.toISOString(),
              expiresAt: row.expiresAt.toISOString(),
            }
          : null,
      };
    }),
);

export interface WithdrawStaffEmailProposalRequest {
  userId: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

/** `DELETE /identity/staff/:userId/email/proposal` — see the header. */
export const withdrawStaffEmailProposal = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/identity/staff/:userId/email/proposal",
  },
  async (req: WithdrawStaffEmailProposalRequest): Promise<{ withdrawn: boolean }> =>
    guard(async () => {
      await requireAccountChanges();
      const a = tenantCaller();
      const { verdict } = callerOf(a);
      if (!verdict.ok) throw await refused(a, null, verdict.refusal);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `withdrawStaffEmailProposal:${req.userId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const target = await targetIn(a, verdict.role, req.userId);
          // Only this academy's own proposal: another academy's (or the member's own request) stays.
          const rows = await db.queryAll<{ id: string }>`
            UPDATE email_changes SET status = 'cancelled', ended_at = now()
            WHERE user_id = ${target.uuid} AND status = 'pending'
              AND proposed_tenant_id = ${fromPublicId("tenant", a.tenantID)}::uuid
            RETURNING id::text AS id`;
          const first = rows[0];
          if (!first) return { withdrawn: false };
          await recordSecurityEvent({
            action: "email.change_withdrawn",
            actorId: a.userID,
            subjectId: target.id,
            realm: { kind: "academy", id: a.tenantID },
          });
          await recordAudit(a, a.tenantID, {
            action: "member.email_change_withdrawn",
            scopePath: rootPathOf(a.grantedPaths) ?? "root",
            target: { type: "user", id: target.id },
            changes: [],
            idempotencyKey: req.idempotencyKey,
            dedupeKey: `member.email_change_withdrawn:${first.id}`,
          });
          return { withdrawn: true };
        },
      );
    }),
);
