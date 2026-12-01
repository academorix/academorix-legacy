import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { guard } from "#lib/errors";
import { activeMembershipsOf } from "../services/membership-store.service";
import { MULTI_ACADEMY_MAX_USERS, multiAcademyAmong } from "./multi-academy-read";
import { getOrm } from "../../../database/orm";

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
  /**
   * The mobile number the member verified on their account (E.164), else null. Only for
   * notifications' SMS / WhatsApp send to this member (FOLLOWUP-G); never stored by the caller.
   */
  verifiedPhone: string | null;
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
        em.execute<
          {
            id: string;
            email: string;
            name: string;
            locale: string | null;
            phone: string | null;
            phone_verified: boolean | null;
          }[]
        >(
          `SELECT u.id AS id, u.email, u.name, u.locale,
                  u."phoneNumber" AS phone, u."phoneNumberVerified" AS phone_verified
             FROM "user" u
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
          verifiedPhone: r.phone_verified && r.phone ? r.phone : null,
        })),
      };
    }),
);

/**
 * Internal (spec 057 V.18): which of these users belong to two or more academies, so their push
 * names the academy. Only active members of the CALLER's academy can be answered; the answer is
 * yes / no per user, never the count or which other academies. Each user's memberships are read as
 * that user (RLS), a few users at a time (multi-academy-read.ts, ACA-2630); a malformed id refuses
 * the call before any read.
 */
export const multiAcademyMembers = api(
  { expose: false, auth: true, method: "POST", path: "/internal/identity/multi-academy" },
  async (req: { userIds: string[] }): Promise<{ userIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.userIds)].slice(0, MULTI_ACADEMY_MAX_USERS);
      for (const id of ids) fromPublicId("user", id);
      return { userIds: await multiAcademyAmong(ids, a.tenantID, activeMembershipsOf) };
    }),
);

/**
 * Internal (marketing's CSV contact import, row 2.75): which of these email addresses belong to
 * an active member of the CALLER's academy, as user ids. An address of anyone else is simply
 * absent (no cross-tenant lookup, no existence leak). Addresses are compared lower-cased.
 */
export const membersByEmail = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/identity/members-by-email",
    sensitive: true,
  },
  async (req: { emails: string[] }): Promise<{ members: { email: string; userId: string }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const emails = [...new Set(req.emails.map((e) => e.trim().toLowerCase()))].slice(0, 500);
      if (emails.length === 0) return { members: [] };
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ id: string; email: string }[]>(
          `SELECT u.id AS id, lower(u.email) AS email FROM "user" u
            WHERE lower(u.email) = ANY(?::text[])
              AND EXISTS (SELECT 1 FROM memberships m WHERE m.tenant_id = ?::uuid AND m.user_id::text = u.id AND m.status = 'active')`,
          [`{${emails.map((e) => `"${e.replace(/["\\]/g, "")}"`).join(",")}}`, tenantUuid],
        ),
      );
      return { members: rows.map((r) => ({ email: r.email, userId: toPublicId("user", r.id) })) };
    }),
);
