import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { getOrm } from "./orm";

/*
 * Internal (added for the notifications service, agent-be-money): the email address and name of
 * users who are active members of the CALLER's academy — the recipients of an email notification.
 * A user id outside the academy is simply absent from the answer (no cross-tenant lookup).
 * PII: the answer is used to send and is never stored by the caller.
 */

export interface ContactWire {
  userId: string;
  email: string;
  name: string;
  /** The language the account asked for at sign-up (en | ar); null when never recorded. */
  locale: string | null;
}

export const contacts = api(
  { expose: false, auth: true, method: "POST", path: "/internal/identity/contacts" },
  async (req: { userIds: string[] }): Promise<{ contacts: ContactWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.userIds)].slice(0, 500).map((id) => fromPublicId("user", id));
      if (ids.length === 0) return { contacts: [] };
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ id: string; email: string; name: string; locale: string | null }[]>(
          `SELECT u.id AS id, u.email, u.name, u.locale FROM "user" u
            WHERE u.id = ANY(?::text[])
              AND EXISTS (SELECT 1 FROM memberships m WHERE m.tenant_id = ?::uuid AND m.user_id::text = u.id AND m.status = 'active')`,
          [`{${ids.join(",")}}`, tenantUuid],
        ),
      );
      return {
        contacts: rows.map((r) => ({
          userId: toPublicId("user", r.id),
          email: r.email,
          name: r.name,
          locale: r.locale,
        })),
      };
    }),
);
