import { fromPublicId, toPublicId } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../lib/errors";
import { getAuth } from "./better-auth";
import { db } from "./db";
import { consolePage } from "./mailer";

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
      const out: DirectoryUserWire[] = [];
      for await (const r of db.query<{
        id: string;
        name: string;
        email: string;
        emailVerified: boolean;
      }>`SELECT id, name, email, "emailVerified" FROM "user" WHERE id = ANY(${ids})`)
        out.push({
          userId: toPublicId("user", r.id),
          name: r.name,
          email: r.email,
          emailVerified: r.emailVerified,
        });
      return { users: out };
    }),
);

/*
 * Internal (ops console, feedback #62): send a user's sign-up verification email again — the
 * "resend owner invite" of an academy whose owner never confirmed their address. The Support
 * Service gates the operator and audits it. A verified account answers `sent: false`.
 */
export const opsResendVerification = api(
  { expose: false, method: "POST", path: "/internal/identity/resend-verification" },
  async (req: { userId: string }): Promise<{ sent: boolean }> =>
    guard(async () => {
      const u = await db.queryRow<{ email: string; emailVerified: boolean }>`
        SELECT email, "emailVerified" FROM "user" WHERE id = ${fromPublicId("user", req.userId)}`;
      if (!u) throw coded.notFound("identity_user_not_found", "user not found");
      if (u.emailVerified) return { sent: false };
      await getAuth().api.sendVerificationEmail({
        body: { email: u.email, callbackURL: consolePage("/") },
      });
      return { sent: true };
    }),
);
