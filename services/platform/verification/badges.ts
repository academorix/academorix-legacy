// Academorix file contract:
// Purpose: badges, part of this unit.
// Boundary: what badges declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { fromPublicId, withTenant } from "@academorix/db";
import { api, type Query } from "encore.dev/api";
import { identity } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { badgeOf } from "./domain";
import { VerificationCaseRow } from "./entities";
import { getOrm } from "./orm";
import type { VerificationBadgeWire } from "./wire";

/*
 * `GET /verification/badges`, written by hand (not generated), moved here unchanged from api.ts:
 * it answers an empty list before any work and calls identity between its checks and the
 * transaction. See service.declaration.ts.
 */

interface BadgesRequest {
  /** Comma-separated user ids (usr_…), at most 100. */
  userIds: Query<"userIds">;
}

/**
 * Verified badges for members of the caller's academy (17.6; 16.6 adds UAE PASS SOP2/3, whose
 * `verifiedAt` is null). Only yes / no + when: no purpose,
 * reason or provider detail. Display only — a badge never grants access.
 */
export const badges = api(
  { expose: true, auth: true, method: "GET", path: "/verification/badges" },
  async (req: BadgesRequest): Promise<{ items: VerificationBadgeWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [
        ...new Set(
          req.userIds
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      ];
      if (ids.length > 100)
        throw coded.invalidArgument("verification_at_most_100_user_ids", "at most 100 user ids");
      for (const id of ids)
        try {
          fromPublicId("user", id);
        } catch {
          throw coded.invalidArgument("verification_not_user_id", "not a user id");
        }
      if (ids.length === 0) return { items: [] };
      // 16.6: a UAE PASS-verified identity (SOP2/3) earns the same badge; ids only, never the idn.
      const uaePass = new Set(
        (await identity.verifiedUsers({ userIds: ids, tenantId: a.tenantID })).verifiedUserIds,
      );
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(VerificationCaseRow, {
          subjectKind: "individual",
          subjectUserId: { $in: ids as never[] },
          status: "verified",
        });
        const now = new Date();
        return {
          items: ids.map((userId) => {
            const at = badgeOf(
              rows.filter((r) => (r.subjectUserId as string | null) === userId),
              now,
            );
            return {
              userId,
              verified: at !== null || uaePass.has(userId),
              verifiedAt: at?.toISOString() ?? null,
            };
          }),
        };
      });
    }),
);
