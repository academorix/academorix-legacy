import { toPublicId } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../../../../../lib/errors";
import { db } from "../../../infra/database";
import { membershipOf } from "../../identity/services/membership-store";

/*
 * Internal (verification 17.4): which of these email addresses belong to ACTIVE members of the
 * given academy. The verification service calls it from a signed provider webhook to match the
 * people a business (KYB) result names to academy members. Answers user ids only (never a name or
 * a non-member's account: an address that is not a member of this academy is simply absent), and
 * the caller never stores the address.
 */
export const matchMembersByEmail = api(
  { expose: false, method: "POST", path: "/internal/identity/match-members-by-email" },
  async (req: {
    tenantId: string;
    emails: string[];
  }): Promise<{ matches: { email: string; userId: string }[] }> =>
    guard(async () => {
      const emails = [
        ...new Set(req.emails.map((e) => e.trim().toLowerCase()).filter(Boolean)),
      ].slice(0, 200);
      if (emails.length === 0) return { matches: [] };
      const rows = await db.rawQueryAll<{ id: string; email: string }>(
        `SELECT id, email FROM "user" WHERE lower(email) = ANY($1::text[])`,
        emails,
      );
      const matches: { email: string; userId: string }[] = [];
      for (const r of rows) {
        const userId = toPublicId("user", r.id);
        if (await membershipOf(userId, req.tenantId))
          matches.push({ email: r.email.toLowerCase(), userId });
      }
      return { matches };
    }),
);
