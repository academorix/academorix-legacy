import { slimAuthData } from "@academorix/backend-kit/auth-data";
import { fromPublicId, tryFromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { assistant } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { coded, guard } from "#lib/errors";
import { systemAuditMessage } from "#lib/system-audit";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { authDataFor } from "../../identity/services/auth.service";
import { db } from "../../../infra/database";
import {
  memberAuthReadOnly,
  memberAuthRefusal,
  memberAuthSystem,
} from "../functions/member-auth-rule.function";

export { MEMBER_AUTH_PURPOSES } from "../functions/member-auth-rule.function";

/*
 * A member's real AuthData for a scheduled AI workflow (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md
 * C10). A cron has no caller, but the morning brief and the weekly summary must read exactly what
 * the member can see (their grants, their children), never more — so the assistant asks identity
 * to build the member's AuthData the same way the auth handler does (`authDataFor`: an active
 * membership in that academy, iam grants, plan state, second-factor enforcement). Guards:
 *
 * - internal only (`expose: false`), and refused inside any request that carries AuthData: a
 *   person's request can never borrow another member's grants; only a system job (no caller) may
 *   ask, and only for an allow-listed purpose;
 * - no session, no second factor, never an operator or an impersonation, and marked read-only:
 *   the AuthData carries `purpose` (the allow-listed purpose) and `readOnly: true`, and every
 *   service refuses it any write — each exposed endpoint but a GET / HEAD / OPTIONS, and each
 *   internal endpoint tagged WRITES_AS_CALLER (platform/service-kit/read-only.ts `readOnlyAuthExposed` /
 *   `readOnlyAuthInternal`, mounted in every service). One exception (ACA-2718):
 *   `ai.channel.approved_write` is not read-only, so the one approved write can run as them. It is
 *   issued only with a one-use grant (`grantId`) that identity redeems through the assistant's
 *   internal check (`assistant.redeemChannelWriteGrant`, verify D2): the assistant made it after
 *   the linked person pressed the chat's Approve button and stepped up in the last ten minutes, it
 *   is bound to the academy, the person, the link and that pressed confirmation, lasts a minute and
 *   is taken once. Without a live grant nothing is issued, whoever asks. The AuthData carries the
 *   mark `aiChannelWrite` (channel + link), so services and the audit can tell it from the
 *   member's own session;
 * - not a member (or a member who must enrol a second factor first) → null, never a guess;
 * - every issue is audited in the academy as a system action (purpose + member id).
 *
 * Needs the security review before any `ai.workflows.*` flag turns on (plan §8).
 */

export interface MemberAuthRequest {
  /** ten_… — from the calling job's own records, never from a client. */
  tenantId: string;
  /** usr_… */
  userId: string;
  /** One of MEMBER_AUTH_PURPOSES (member-auth-rule.ts). */
  purpose: string;
  /**
   * `ai.channel.approved_write` only (and required there): the one-use grant the assistant made for
   * the pressed confirmation (assistant channels/write-grant.ts), never from a client.
   */
  grantId?: string;
}

export const memberAuthData = api(
  { expose: false, auth: false, method: "POST", path: "/internal/identity/member-auth" },
  async (req: MemberAuthRequest): Promise<{ authData: AuthData | null }> =>
    guard(async () => {
      const refusal = memberAuthRefusal(req.purpose, getAuthData() !== null, !!req.grantId);
      if (refusal) throw coded.permissionDenied("identity_member_auth_refused", refusal);
      if (!tryFromPublicId("tenant", req.tenantId) || !tryFromPublicId("user", req.userId))
        throw coded.invalidArgument(
          "identity_tenantid_and_userid_must_be_public_ids",
          "tenantId and userId must be public ids",
        );
      const userUuid = fromPublicId("user", req.userId);
      const user = await db.queryRow<{
        name: string;
        personId: string | null;
        deletion_requested_at: Date | null;
      }>`SELECT name, "personId", "deletion_requested_at" FROM "user" WHERE id = ${userUuid}`;
      if (!user || user.deletion_requested_at) return { authData: null };
      const a = await authDataFor(
        {
          method: "bearer",
          userUuid,
          name: user.name,
          personID: user.personId ?? null,
          sessionID: null,
          activeTenantId: req.tenantId,
          impersonationId: null,
          secondFactor: null,
          secondFactorAt: null,
        },
        null,
      );
      if (a.tenantID !== req.tenantId || a.factorEnrolmentDue || a.tenantStatus === "suspended")
        return { authData: null };
      // Read-only (the purpose and the mark) for every purpose but an approved chat write
      // (member-auth-rule.ts `memberAuthReadOnly`). That one is issued only for a live one-use grant,
      // taken here through the assistant's check, and carries the chat's mark instead (verify D2).
      const readOnly = memberAuthReadOnly(req.purpose);
      let mark: { channel: string; linkId: string; confirmationRef: string } | null = null;
      if (!readOnly) {
        const redeemed = await assistant
          .redeemChannelWriteGrant({
            grantId: req.grantId ?? "",
            tenantId: req.tenantId,
            userId: req.userId,
          })
          .catch(() => ({ grant: null }));
        if (!redeemed.grant) return { authData: null };
        mark = redeemed.grant;
      }
      const issued: AuthData = {
        ...a,
        operator: false,
        actingFor: null,
        sessionRef: null,
        ...(mark
          ? { readOnly: false, aiChannelWrite: { channel: mark.channel, linkId: mark.linkId } }
          : { purpose: req.purpose, readOnly: true }),
      };
      await auditRecorded.publish(
        systemAuditMessage(req.tenantId, memberAuthSystem(req.purpose), {
          action: "identity.member_auth_issued",
          scopePath: issued.grantedPaths[0]?.split(".")[0] ?? "academy",
          target: { type: "user", id: req.userId },
          changes: [
            { field: "purpose", after: req.purpose, class: "internal" },
            ...(mark
              ? [
                  { field: "channel", after: mark.channel, class: "internal" },
                  { field: "link", after: mark.linkId, class: "internal" },
                  { field: "confirmation", after: mark.confirmationRef, class: "internal" },
                ]
              : []),
          ],
        }),
      );
      // Ids only (ACA-2952): the job's calls carry it in x-encore-meta-authdata and their traces.
      return { authData: slimAuthData(issued) };
    }),
);
