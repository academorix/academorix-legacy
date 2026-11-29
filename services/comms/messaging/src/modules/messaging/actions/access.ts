import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";
import { myMember } from "../functions/own-member";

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
        // G-1: a stored athlete login under 13 is no member (own-member.ts).
        const member = await myMember(em, a.userID, req.threadId);
        // DSL oversight is NOT readable (they use messages.oversee, not presence).
        return { readable: !!member };
      });
    }),
);
