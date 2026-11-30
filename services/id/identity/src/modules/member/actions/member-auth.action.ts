import { fromPublicId, tryFromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { getAuthData } from "~encore/auth";

import type { AuthData } from "#lib/auth-data";
import { coded, guard } from "#lib/errors";
import { systemAuditMessage } from "#lib/system-audit";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { authDataFor } from "../../identity/services/auth.service";
import { db } from "../../../infra/database";
import { memberAuthRefusal } from "../functions/member-auth-rule.function";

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
 *   `readOnlyAuthInternal`, mounted in every service);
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
}

export const memberAuthData = api(
  { expose: false, auth: false, method: "POST", path: "/internal/identity/member-auth" },
  async (req: MemberAuthRequest): Promise<{ authData: AuthData | null }> =>
    guard(async () => {
      const refusal = memberAuthRefusal(req.purpose, getAuthData() !== null);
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
      const issued: AuthData = {
        ...a,
        operator: false,
        actingFor: null,
        sessionID: null,
        purpose: req.purpose,
        readOnly: true,
      };
      await auditRecorded.publish(
        systemAuditMessage(req.tenantId, "Academorix AI workflows", {
          action: "identity.member_auth_issued",
          scopePath: issued.grantedPaths[0]?.split(".")[0] ?? "academy",
          target: { type: "user", id: req.userId },
          changes: [{ field: "purpose", after: req.purpose, class: "internal" }],
        }),
      );
      return { authData: issued };
    }),
);
