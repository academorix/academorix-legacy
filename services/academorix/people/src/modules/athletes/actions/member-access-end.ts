/**
 * @file member-access-end.ts
 * @description Ending a person's access to one academy, people's half (ACA-2769 e1v, ACA-2773).
 * identity orchestrates the removal (academy-removal.ts: the membership, grants, sessions, API
 * keys) and calls this internal endpoint for the one thing people owns that would undo it: an open
 * family invite addressed to the person. Accepting one claims its guardian links and calls
 * identity.addMembership, which makes an ended membership active again and brings the guardian
 * grants back, so a guardian the academy removed could walk back in through an invite sent before
 * the removal. Every invite to them still open here (`held`, `awaiting_approval`, `sent`; a
 * guardian invite or an own-login one) is revoked, its inbox entry dropped, and each revocation
 * audited. The academy brings the person back only with a new invite.
 *
 * Purpose: revoke the person's open family invites in the caller's academy.
 * Boundary: internal only (`expose: false`), bound by the caller's AuthData for THAT academy (RLS
 * keeps the statement inside it); identity has already decided who may end whose access. The
 * person is named by id only; no address or child name is read or returned. A second call is a
 * no-op.
 * Runtime: Encore service (people).
 * Governing contract: Linear ACA-2769, ACA-2773; AGENTS.md rule 10.
 */
import { fromPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { FamilyInviteInboxRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/** `POST /internal/people/family-invites/end` request. */
export interface EndFamilyInvitesRequest {
  /** The person losing access (`usr_…`). */
  subjectUserId: string;
}

/** What was revoked: a count only. */
export interface EndFamilyInvitesWire {
  invitesRevoked: number;
}

/** The statuses of an invite that can still be accepted, now or once sent or approved. */
export const OPEN_INVITE_STATUSES = ["held", "awaiting_approval", "sent"] as const;

/**
 * Revoke every open family invite addressed to the person in the caller's academy. Idempotent:
 * an invite already accepted, revoked or expired is left as it is and not audited again.
 */
export const endFamilyInvites = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/people/family-invites/end",
    tags: ["writes-as-caller"],
  },
  async (req: EndFamilyInvitesRequest): Promise<EndFamilyInvitesWire> =>
    guard(async () => {
      const a = tenantCaller();
      const subjectUuid = tryFromPublicId("user", req.subjectUserId);
      if (!subjectUuid) throw coded.invalidArgument("people_invalid_argument", "a user id");
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const revoked = await withTenant(await getOrm(), a, async (em) => {
        const rows = await em.execute<{ id: string; scope_path: string | null }[]>(
          `WITH ended AS (
             UPDATE family_invites SET status = 'revoked', revoked_at = now(), updated_at = now()
              WHERE tenant_id = ?::uuid AND guardian_user_id = ?::uuid
                AND status = ANY(?::text[])
              RETURNING id, athlete_ids)
           SELECT e.id::text AS id,
                  (SELECT x.scope_path::text FROM athletes x WHERE x.id = e.athlete_ids[1])
                    AS scope_path
             FROM ended e`,
          [tenantUuid, subjectUuid, `{${OPEN_INVITE_STATUSES.join(",")}}`],
        );
        const ids = rows.map((r) => toPublicId("familyInvite", r.id));
        if (ids.length)
          await em.nativeDelete(FamilyInviteInboxRow, { inviteId: { $in: ids as never[] } });
        return rows.map((r, i) => ({ id: ids[i]!, scopePath: r.scope_path }));
      });
      for (const inv of revoked)
        await recordAudit(a, a.tenantID, {
          action: "family_invite.revoked",
          scopePath: inv.scopePath ?? a.grantedPaths[0] ?? "root",
          target: { type: "family_invite", id: inv.id, label: null },
          reason: "the person no longer has access to the academy",
          dedupeKey: `family_invite.revoked:${inv.id}`,
        });
      return { invitesRevoked: revoked.length };
    }),
);
