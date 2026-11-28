import { tryFromPublicId, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { info } from "encore.dev/log";
import { notifications } from "~encore/clients";

import { guard } from "../../lib/errors";
import { sendIntents } from "../../lib/notify-intents";
import { AccountMemberRow, AccountRow } from "./entities";
import { organizationAcademyIds, organizationMembers } from "./org-access";
import { breakGlassNotices } from "./org-break-glass";
import { getOrm } from "./orm";

/*
 * What identity needs to enforce an organization's "single sign-on only" at sign-in (CTO ruling,
 * 28 Nov 2026; identity org-sso-sign-in.ts). Internal only: identity calls them from Better
 * Auth's session create hook, after the person proved the account.
 *
 *   POST /internal/tenancy/organization-sso-memberships   the person's organizations and role
 *   POST /internal/tenancy/organization-break-glass       tell the other owners and admins
 */

export interface OrgSsoMembershipWire {
  /** acc_… */
  accountId: string;
  name: string;
  /** owner · admin · viewer */
  role: string;
}

/** Every organization the person is a member of, with their role (none for anyone else). */
export const organizationSsoMemberships = api(
  { expose: false, method: "POST", path: "/internal/tenancy/organization-sso-memberships" },
  async (req: { userId: string }): Promise<{ memberships: OrgSsoMembershipWire[] }> =>
    guard(async () => {
      if (!tryFromPublicId("user", req.userId)) return { memberships: [] };
      return withGlobal(await getOrm(), async (em) => {
        const rows = await em.find(AccountMemberRow, { userId: req.userId });
        if (rows.length === 0) return { memberships: [] };
        const accounts = await em.find(
          AccountRow,
          { id: { $in: rows.map((r) => r.accountId) } },
          { fields: ["id", "name"] },
        );
        const nameOf = new Map(accounts.map((a) => [a.id, a.name]));
        return {
          memberships: rows.map((r) => ({
            accountId: r.accountId,
            name: nameOf.get(r.accountId) ?? "",
            role: r.role,
          })),
        };
      });
    }),
);

/**
 * A break-glass sign-in happened (identity org-sso-sign-in.ts): the organization's other owners and
 * admins are told in-app, through notifications (the rules are org-break-glass.ts). Best effort:
 * identity never fails the sign-in on it.
 */
export const alertOrganizationBreakGlass = api(
  { expose: false, method: "POST", path: "/internal/tenancy/organization-break-glass" },
  async (req: { accountId: string; userId: string; at: string }): Promise<{ notified: number }> =>
    guard(async () => {
      if (!tryFromPublicId("account", req.accountId) || !tryFromPublicId("user", req.userId))
        return { notified: 0 };
      const at = Number.isFinite(Date.parse(req.at)) ? req.at : new Date().toISOString();
      const notices = breakGlassNotices({
        accountId: req.accountId,
        actorUserId: req.userId,
        members: (await organizationMembers(req.accountId)).map((m) => ({
          userId: m.userId,
          role: m.role,
          academyIds: m.academyIds ?? null,
        })),
        academyIds: await organizationAcademyIds(req.accountId),
        at,
      });
      for (const n of notices)
        await sendIntents((r, o) => notifications.emitIntents(r, o), [n.intent], "tenancy", {
          tenantId: n.tenantId,
        });
      info("organization break-glass sign-in alerted", {
        accountId: req.accountId,
        notified: notices.length,
      });
      return { notified: notices.length };
    }),
);
