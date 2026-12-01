import { fromPublicId, toPublicId } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { USER_DIRECTORY_MAX } from "../../../../../../platform/service-kit/id-batches";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../infra/database";
import { consolePage } from "../services/mailer.service";

/*
 * Internal (BL 2.12): name, email and verification state of the members of an ORGANIZATION
 * (tenancy `account_members`), which span academies, so `contacts` (bound to one academy's
 * memberships) can't answer. tenancy calls it only with the user ids of an organization the
 * caller belongs to and shows them on the organization's member list (owners / admins).
 * Unknown ids are simply absent. Never stored by the caller. At most `USER_DIRECTORY_MAX` (500) ids
 * are answered per call: a caller with more reads them in chunks (lib/id-batches.ts `inChunks`).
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
      const ids = [...new Set(req.userIds)]
        .slice(0, USER_DIRECTORY_MAX)
        .map((id) => fromPublicId("user", id));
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
 * Internal (ACA-2142): the VERIFIED accounts behind up to 10 email addresses, for support's one-time operator bootstrap
 * (support/ops-bootstrap.ts). An address with no account, or an account whose address was never verified, is simply absent
 * (anyone could have registered an unverified account with someone else's address). Answers ids and names only; the
 * caller never logs or stores the addresses.
 */
export const verifiedUsersByEmail = api(
  { expose: false, method: "POST", path: "/internal/identity/verified-users-by-email" },
  async (req: { emails: string[] }): Promise<{ users: { email: string; userId: string }[] }> =>
    guard(async () => {
      const emails = [
        ...new Set(req.emails.map((e) => e.trim().toLowerCase()).filter((e) => e.includes("@"))),
      ].slice(0, 10);
      if (emails.length === 0) return { users: [] };
      const out: { email: string; userId: string }[] = [];
      for await (const r of db.query<{ id: string; email: string }>`
        SELECT id, lower(email) AS email FROM "user"
         WHERE lower(email) = ANY(${emails}) AND "emailVerified" = true`)
        out.push({ email: r.email, userId: toPublicId("user", r.id) });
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
