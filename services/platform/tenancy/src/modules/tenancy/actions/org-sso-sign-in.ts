import { fromPublicId, newPublicId, tryFromPublicId, withGlobal } from "@academorix/db";
import { currentRequest } from "encore.dev";
import { api } from "encore.dev/api";
import { info } from "encore.dev/log";
import { notifications } from "~encore/clients";

import { coded, guard } from "../../../../../service-kit/errors";
import { sendIntents } from "../../../../../service-kit/notify-intents";
import { publishAuditMessage } from "../functions/audit-publish.function";
import { AccountMemberRow, AccountRow } from "../../../database/entities/entities";
import {
  organizationAcademyIds,
  organizationMembers,
  rootPathOf,
} from "../../org/services/org-access.service";
import { breakGlassAuditMessages, breakGlassNotices, domainLapsedNotices } from "./org-break-glass";
import { guestRoleFlaggedAuditMessages } from "./org-security-audit";
import { getOrm } from "../../../database/orm";

/*
 * What identity needs to enforce an organization's "single sign-on only" at sign-in (CTO ruling,
 * 28 Nov 2026; identity org-sso-sign-in.ts). Internal only: identity calls them from Better
 * Auth's session create hook, after the person proved the account.
 *
 *   POST /internal/tenancy/organization-sso-memberships   the person's organizations and role
 *   POST /internal/tenancy/organization-break-glass-audit the audit lines (identity refuses
 *                                                         the sign-in when this fails)
 *   POST /internal/tenancy/organization-break-glass       tell the other owners and admins
 *   POST /internal/tenancy/organization-guest-role        a guest found holding an owner or
 *                                                         admin role (option A, FIG-88): flag
 *                                                         the grant, an audit line per academy
 *   POST /internal/tenancy/organization-domain-lapsed     a lapsed domain kept verified so no
 *                                                         owner or admin is locked out (auth
 *                                                         realm r3): tell the owners and admins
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
 * A break-glass sign-in is about to be allowed (identity org-sso-sign-in.ts): one audit line in each
 * of the organization's academies (org-break-glass.ts), ids only. Not best effort: any failure
 * answers an error, and identity then refuses the sign-in (its record is its condition). An
 * organization with no academy has no audit log to write to; identity's security event, written
 * first, is then the record.
 */
export const recordOrganizationBreakGlass = api(
  { expose: false, method: "POST", path: "/internal/tenancy/organization-break-glass-audit" },
  async (req: { accountId: string; userId: string; at: string }): Promise<{ written: number }> =>
    guard(async () => {
      if (!tryFromPublicId("account", req.accountId) || !tryFromPublicId("user", req.userId))
        throw coded.invalidArgument("invalid_input", "the organization or the person is invalid");
      const at = Number.isFinite(Date.parse(req.at)) ? req.at : new Date().toISOString();
      const roots = new Map<string, string>();
      for (const tenantId of await organizationAcademyIds(req.accountId))
        roots.set(tenantId, await rootPathOf(tenantId));
      const messages = breakGlassAuditMessages({
        accountId: req.accountId,
        actorUserId: req.userId,
        roots,
        at,
        requestId: currentRequest()?.trace?.traceId ?? newPublicId("event"),
      });
      for (const m of messages) await publishAuditMessage(m);
      info("organization break-glass sign-in audited", {
        accountId: req.accountId,
        written: messages.length,
      });
      return { written: messages.length };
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

/**
 * A guest (an address on none of the organization's verified single sign-on domains) was found
 * holding an owner or admin role at sign-in and refused (identity org-sso-sign-in.ts). The member
 * row is flagged (`guest_flagged_at`, kept until an owner changes the role to one a guest may
 * hold) and each academy's audit log gets a line, ids only. The role itself is left for an owner to
 * change: the sign-in refusal already keeps the guest out. Identity calls it best effort.
 */
export const flagOrganizationGuestRole = api(
  { expose: false, method: "POST", path: "/internal/tenancy/organization-guest-role" },
  async (req: {
    accountId: string;
    userId: string;
    role: string;
    at: string;
  }): Promise<{ flagged: boolean; written: number }> =>
    guard(async () => {
      if (!tryFromPublicId("account", req.accountId) || !tryFromPublicId("user", req.userId))
        throw coded.invalidArgument("invalid_input", "the organization or the person is invalid");
      const at = Number.isFinite(Date.parse(req.at)) ? req.at : new Date().toISOString();
      const flagged = await withGlobal(await getOrm(), async (em) => {
        const rows = await em.execute<{ user_id: string }[]>(
          `UPDATE account_members SET guest_flagged_at = coalesce(guest_flagged_at, ?::timestamptz)
            WHERE account_id = ?::uuid AND user_id = ? AND role IN ('owner', 'admin')
            RETURNING user_id`,
          [at, fromPublicId("account", req.accountId), req.userId],
        );
        return rows.length > 0;
      });
      if (!flagged) return { flagged: false, written: 0 };
      const roots = new Map<string, string>();
      for (const tenantId of await organizationAcademyIds(req.accountId))
        roots.set(tenantId, await rootPathOf(tenantId));
      const messages = guestRoleFlaggedAuditMessages({
        accountId: req.accountId,
        guestUserId: req.userId,
        roots,
        at,
        requestId: currentRequest()?.trace?.traceId ?? newPublicId("event"),
      });
      for (const m of messages) await publishAuditMessage(m);
      info("organization guest role flagged", {
        accountId: req.accountId,
        written: messages.length,
      });
      return { flagged: true, written: messages.length };
    }),
);

/**
 * A verified single sign-on domain lapsed, and dropping it would lock out `people` owners or admins
 * (identity sso.ts `recheckDomains`, auth realm r3): it stays verified with a warning, and the
 * organization's owners and admins are told in-app (org-break-glass.ts `domainLapsedNotices`). The
 * domain and the count only. Identity calls it best effort, and logs an Ops alert either way.
 */
export const alertOrganizationDomainLapsed = api(
  { expose: false, method: "POST", path: "/internal/tenancy/organization-domain-lapsed" },
  async (req: {
    accountId: string;
    domain: string;
    people: number;
    at: string;
  }): Promise<{ notified: number }> =>
    guard(async () => {
      if (!tryFromPublicId("account", req.accountId)) return { notified: 0 };
      const at = Number.isFinite(Date.parse(req.at)) ? req.at : new Date().toISOString();
      const notices = domainLapsedNotices({
        accountId: req.accountId,
        domain: req.domain.slice(0, 253),
        people: Math.max(0, Math.trunc(req.people)),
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
      info("organization domain lapse alerted", {
        accountId: req.accountId,
        notified: notices.length,
      });
      return { notified: notices.length };
    }),
);
