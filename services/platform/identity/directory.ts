import { fromPublicId, toPublicId } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../lib/errors";
import { db } from "./db";

/*
 * Internal (BL 2.12): name, email and verification state of the members of an ORGANIZATION
 * (tenancy `account_members`), which span academies, so `contacts` (bound to one academy's
 * memberships) can't answer. tenancy calls it only with the user ids of an organization the
 * caller belongs to and shows them on the organization's member list (owners / admins).
 * Unknown ids are simply absent. Never stored by the caller.
 */

export interface DirectoryUserWire {
  userId: string;
  name: string;
  email: string;
  emailVerified: boolean;
}

export const userDirectory = api(
  { expose: false, method: "POST", path: "/internal/identity/user-directory" },
  async (req: { userIds: string[] }): Promise<{ users: DirectoryUserWire[] }> =>
    guard(async () => {
      const ids = [...new Set(req.userIds)].slice(0, 500).map((id) => fromPublicId("user", id));
      if (ids.length === 0) return { users: [] };
      const list = `{${ids.join(",")}}`; // uuids only (fromPublicId validated each)
      const out: DirectoryUserWire[] = [];
      for await (const r of db.query<{
        id: string;
        name: string;
        email: string;
        emailVerified: boolean;
      }>`SELECT id, name, email, "emailVerified" FROM "user" WHERE id = ANY(${list}::text[])`)
        out.push({
          userId: toPublicId("user", r.id),
          name: r.name,
          email: r.email,
          emailVerified: r.emailVerified,
        });
      return { users: out };
    }),
);
