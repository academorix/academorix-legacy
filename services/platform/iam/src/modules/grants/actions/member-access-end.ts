/**
 * Ending a person's access to one academy, iam's half (ACA-2773). identity orchestrates the whole
 * removal (academy-removal.ts: the membership, the sessions, the API keys, the audit) and calls
 * this internal endpoint for the two things iam owns:
 *
 *   - every live grant the person holds in the academy is revoked (soft: the row stays for history),
 *     whatever gave it: the Access screen, an invite, a guardian link, a founder grant or an
 *     organization (`origin_account_id`). The grants version is bumped once, so the next request
 *     resolves no grant at all;
 *   - every pending staff invite addressed to the person's address, and every pending one the person
 *     sent, is revoked: a removed admin can't come back through an invite to another address of theirs,
 *     and an old invite to them can't undo the removal.
 *
 * Internal and bound by the caller's AuthData for THAT academy (RLS keeps every statement inside it):
 * identity has already decided who may end whose access (an owner / admin with `iam.grants.manage`
 * and a fresh second factor, the person themself leaving, or the organization's directory). Each
 * revoked grant and invite is audited and published as `grant-changed`; a second call is a no-op.
 */

import { fromPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import { recordAudit } from "../../../../../../academorix/scheduling/src/modules/scheduling/functions/audit-publish.function";
import { publishGrantChangesSoon, stageGrantChange } from "./grant-outbox";
import { bumpVersion } from "../services/grants.service";
import { getOrm } from "../../../database/orm";

/** The causes identity sends (identity/academy-removal-rule.ts `EndCause`). */
export type MemberAccessEndCause = "removed" | "left" | "deprovisioned" | "account_deleted";

/** `POST /internal/iam/member-access/end` request. */
export interface EndMemberAccessRequest {
  /** The person losing access (`usr_…`). */
  subjectUserId: string;
  /** Their account address (normalised), to find invites sent to it; null when unknown. */
  email: string | null;
  cause: MemberAccessEndCause;
}

/** What was revoked, for identity's summary and security event. */
export interface EndMemberAccessWire {
  grantsRevoked: number;
  invitesRevoked: number;
}

interface RevokedGrant {
  id: string;
  scope_path: string;
  role: string | null;
  permission: string | null;
}

interface RevokedInvite {
  id: string;
  role: string;
}

/** The reason written on each audit entry, per cause. */
const REASON: Record<MemberAccessEndCause, string> = {
  removed: "Removed from the academy",
  left: "Left the academy",
  deprovisioned: "Removed by the organization's directory",
  account_deleted: "The person deleted their account",
};

const CAUSES = new Set<string>(["removed", "left", "deprovisioned", "account_deleted"]);

/**
 * Revoke every live grant of the person in the caller's academy and every pending staff invite to
 * or from them. Idempotent: what is already revoked is left as it is and not audited again.
 */
export const endMemberAccess = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/iam/member-access/end",
    tags: ["writes-as-caller"],
  },
  async (req: EndMemberAccessRequest): Promise<EndMemberAccessWire> =>
    guard(async () => {
      const a = tenantCaller();
      const subjectUuid = tryFromPublicId("user", req.subjectUserId);
      if (!subjectUuid || !CAUSES.has(req.cause))
        throw coded.invalidArgument("iam_invalid_argument", "a user id and a known cause");
      // The one spelling of the id (public ids decode without regard to case): what is published.
      const subjectUserId = toPublicId("user", subjectUuid);
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const actorUuid = tryFromPublicId("user", a.userID);
      const email = req.email?.trim().toLowerCase() || null;
      const out = await withTenant(await getOrm(), a, async (em) => {
        const grants = await em.execute<RevokedGrant[]>(
          `UPDATE grants SET revoked_at = now(), revoked_by = ?::uuid, updated_at = now()
            WHERE tenant_id = ?::uuid AND subject_user_id = ?::uuid AND revoked_at IS NULL
            RETURNING id::text AS id, scope_path::text AS scope_path, role, permission`,
          [actorUuid, tenantUuid, subjectUuid],
        );
        if (grants.length) await bumpVersion(em, tenantUuid, subjectUuid);
        // ACA-2929: each revocation's event commits with it (iam's outbox), published just below.
        for (const g of grants)
          await stageGrantChange(em, a.tenantID, "revoked", {
            id: toPublicId("grant", g.id),
            subjectUserId,
            role: g.role,
            permission: g.permission,
            scopePath: g.scope_path,
          });
        const invites = await em.execute<RevokedInvite[]>(
          `UPDATE staff_invites SET status = 'revoked', revoked_at = now()
            WHERE tenant_id = ?::uuid AND status = 'pending'
              AND (invited_by = ?::uuid OR (?::text IS NOT NULL AND lower(email) = ?::text))
            RETURNING id::text AS id, role`,
          [tenantUuid, subjectUuid, email, email],
        );
        return { grants, invites };
      });
      if (out.grants.length) await publishGrantChangesSoon(a.tenantID);
      if (out.grants.length || out.invites.length) {
        const root = await tenancy.rootScope();
        for (const g of out.grants) {
          const grantId = toPublicId("grant", g.id);
          await recordAudit(a, a.tenantID, {
            action: "grant.revoked",
            scopePath: g.scope_path,
            target: { type: "grant", id: grantId, label: g.role ?? g.permission ?? null },
            changes: [{ field: "revokedAt", after: new Date().toISOString(), class: "public" }],
            reason: REASON[req.cause],
            dedupeKey: `grant.revoked:${grantId}`,
          });
        }
        for (const i of out.invites) {
          const inviteId = toPublicId("staffInvite", i.id);
          await recordAudit(a, a.tenantID, {
            action: "staff_invite.revoked",
            scopePath: root.path,
            target: { type: "staff_invite", id: inviteId, label: i.role },
            changes: [{ field: "status", before: "pending", after: "revoked", class: "public" }],
            reason: REASON[req.cause],
            dedupeKey: `staff_invite.revoked:${inviteId}`,
          });
        }
      }
      return { grantsRevoked: out.grants.length, invitesRevoked: out.invites.length };
    }),
);
