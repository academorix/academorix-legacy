import { withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "#lib/errors";
import { ownerByAccount } from "./directory-owner";
import { AccountMemberRow, TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { liveBranchCount, planOf, planUsageCounts } from "./plans.action";

/*
 * Internal, for the Support Service's Operator Console (spec 046, criteria 5.4 / 5.5): every
 * academy with its slug, status, plan and usage COUNTS — never a name of an athlete, guardian or
 * staff member. The registry is global; each academy's plan and branch count are read inside
 * that academy's own tenant context (RLS), one at a time. The Support Service checks the
 * Operator Flag before calling; this endpoint is not exposed.
 *
 * ACA-2633 (board OpsAcademies): each entry also names the founding offer key the academy holds
 * and the user id of its organization's owner (founding owner first; `account_members` is a
 * global registry, read once for every row). The Support Service resolves the owner's name.
 */

export interface OperatorDirectoryEntry {
  id: string;
  name: string;
  slug: string;
  status: string;
  /** The App Store review academy (`tenants.is_demo`): not a customer. */
  isDemo: boolean;
  plan: string | null;
  planStatus: string | null;
  trialEndsAt: string | null;
  /** ISO 3166-1 alpha-2 where a self-served academy is based; null when we provisioned it. */
  country: string | null;
  /** The academy's home data region (ADR 0046): a registry id, e.g. `uae`. */
  dataRegion: string;
  createdAt: string;
  /**
   * The data processing agreement the academy accepted (migration 65): the version ("v1.0", or
   * "v1.0 (pre-record)" for an academy founded before it was recorded), when and by whom (a user
   * id; the Support Service resolves the name). Null = none recorded.
   */
  dpa: { version: string; acceptedAt: string | null; acceptedBy: string | null } | null;
  branches: number | null;
  athletes: number | null;
  staffLogins: number | null;
  /** The founding offer key the academy holds (L13), or null without one. */
  foundingOffer: string | null;
  /** The user id of the organization's owner (founding owner first), or null when none is recorded. */
  ownerUserId: string | null;
}

/** Per-academy reads in flight at once: well under the pool, so tenant requests keep a connection. */
const DIRECTORY_CONCURRENCY = 8;

export const operatorDirectory = api(
  { expose: false, method: "POST", path: "/internal/tenancy/operator-directory" },
  async (req: { limit?: number; ids?: string[] }): Promise<{ tenants: OperatorDirectoryEntry[] }> =>
    guard(async () => {
      const orm = await getOrm();
      const limit = Math.min(Math.max(req.limit ?? 200, 1), 500);
      // `ids`: one academy's detail page (ops console) reads just that row.
      const where = req.ids ? { id: { $in: req.ids.slice(0, 100) as never[] } } : {};
      const rows = await withGlobal(orm, (em) =>
        em.find(TenantRow, where, { orderBy: { name: "asc" }, limit }),
      );
      // The organizations' owners in one read (a global registry, ids only).
      const accountIds = [...new Set(rows.map((t) => t.accountId as string))];
      const owners = ownerByAccount(
        accountIds.length
          ? await withGlobal(orm, (em) =>
              em.find(AccountMemberRow, {
                accountId: { $in: accountIds as never[] },
                role: "owner",
              }),
            )
              .then((members) =>
                members.map((m) => ({
                  accountId: m.accountId as string,
                  userId: m.userId,
                  role: m.role,
                  addedBy: m.addedBy ?? null,
                  createdAt: m.createdAt,
                })),
              )
              // An owner that can't be read leaves the column empty, never the list.
              .catch(() => [])
          : [],
      );
      // One short transaction per academy, a few at a time (sequential took 12–30 s at 500 rows).
      const entry = async (t: (typeof rows)[number]): Promise<OperatorDirectoryEntry> => {
        const id = t.id as string;
        const extra = await withTenant(orm, { tenantID: id }, async (em) => ({
          plan: await planOf(em),
          branches: await liveBranchCount(em),
          ...(await planUsageCounts(em)),
        })).catch(() => ({ plan: null, branches: null, athletes: null, staffLogins: null }));
        return {
          id,
          name: t.name,
          slug: t.slug,
          status: t.status,
          isDemo: t.isDemo,
          plan: extra.plan?.plan ?? null,
          planStatus: extra.plan?.status ?? null,
          trialEndsAt: extra.plan?.trialEndsAt?.toISOString() ?? null,
          country: t.country ?? null,
          dataRegion: t.dataRegion,
          createdAt: t.createdAt.toISOString(),
          dpa: t.dpaVersionAccepted
            ? {
                version: t.dpaVersionAccepted,
                acceptedAt: t.dpaAcceptedAt?.toISOString() ?? null,
                acceptedBy: t.dpaAcceptedBy ?? null,
              }
            : null,
          branches: extra.branches,
          athletes: extra.athletes,
          staffLogins: extra.staffLogins,
          foundingOffer: extra.plan?.offer ?? null,
          ownerUserId: owners.get(t.accountId as string) ?? null,
        };
      };
      const tenants: OperatorDirectoryEntry[] = [];
      for (let i = 0; i < rows.length; i += DIRECTORY_CONCURRENCY)
        tenants.push(...(await Promise.all(rows.slice(i, i + DIRECTORY_CONCURRENCY).map(entry))));
      return { tenants };
    }),
);
