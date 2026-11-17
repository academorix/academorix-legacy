// Academorix file contract:
// Purpose: Declares the internal endpoint that tells presence whether the caller is a member of a thread, with tenant and user from AuthData and no DSL oversight path.
// Boundary: what thread-access.action declares and nothing the rest of the messaging module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { MemberRow } from "../../../../entities";
import { getOrm } from "../../../../orm";

/*
 * Thread admission for presence (spec 047): an internal endpoint that answers whether
 * the caller is a thread member. Tenant and user come from AuthData only — the client
 * sends nothing. DSL oversight is NOT readable through this path (they read through
 * messages.oversee, not presence).
 */

export const threadAccess = api(
  { expose: false, auth: true, method: "POST", path: "/internal/messaging/thread-access" },
  async (req: { threadId: string }): Promise<{ readable: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      try {
        fromPublicId("thread", req.threadId);
      } catch {
        // Malformed id: no existence leak.
        return { readable: false };
      }
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const member = await em.findOne(MemberRow, {
          threadId: req.threadId as never,
          userId: a.userID as never,
        });
        // DSL oversight is NOT readable (they use messages.oversee, not presence).
        return { readable: !!member };
      });
    }),
);
