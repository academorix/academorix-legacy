import { toPublicId, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, info } from "encore.dev/log";
import { iam } from "~encore/clients";

import { guard } from "../../../../../../lib/errors";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { AccountMemberRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { refreshStaleRollups } from "../../tenancy/actions/rollups";

/*
 * Organization upkeep (BL 2.12).
 *
 * Owner backfill: organizations created before `account_members` existed (the dev seed,
 * sales-provisioned and early self-serve academies) have no member, so nobody sees them as an
 * organization — their academies still show in the switcher through academy memberships. The
 * sweep makes a user owner of such an organization only when they hold the `owner` grant on the
 * root of EVERY academy of it: becoming organization owner then gives them nothing they don't
 * already have. Anything less (two academies with different owners) stays memberless for an
 * operator to settle — the sweep never widens anyone's access.
 */

export const backfillOrganizationOwners = api(
  { expose: false, method: "POST", path: "/internal/tenancy/organizations/backfill-owners" },
  async (): Promise<{ organizations: number; owners: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const rows = await withGlobal(orm, (em) =>
        em.execute<{ account_id: string; tenant_id: string }[]>(
          `SELECT a.id::text AS account_id, t.id::text AS tenant_id
             FROM accounts a JOIN tenants t ON t.account_id = a.id
            WHERE NOT EXISTS (SELECT 1 FROM account_members m WHERE m.account_id = a.id)
            ORDER BY a.created_at`,
        ),
      );
      const byAccount = new Map<string, string[]>();
      for (const r of rows)
        byAccount.set(r.account_id, [
          ...(byAccount.get(r.account_id) ?? []),
          toPublicId("tenant", r.tenant_id),
        ]);
      let organizations = 0;
      let owners = 0;
      for (const [uuid, tenantIds] of byAccount) {
        const accountId = toPublicId("account", uuid);
        try {
          let common = null as Set<string> | null;
          for (const tenantId of tenantIds) {
            const { userIds } = await iam.rootOwners({
              authData: authAs({ tenantID: tenantId, name: "Organisation backfill" }),
            });
            const here = new Set(userIds);
            common = common ? new Set([...common].filter((u) => here.has(u))) : here;
            if (common.size === 0) break;
          }
          if (!common?.size) continue;
          const now = new Date();
          await withGlobal(orm, async (em) => {
            // Re-check inside: a sign-up may have written the founder meanwhile.
            if (await em.count(AccountMemberRow, { accountId: accountId as never })) return;
            for (const userId of common!)
              em.create(AccountMemberRow, {
                accountId: accountId as never,
                userId,
                role: "owner",
                academyIds: null,
                addedBy: null,
                createdAt: now,
                updatedAt: now,
              });
            await em.flush();
            organizations++;
            owners += common!.size;
          });
        } catch (e) {
          error("organization owner backfill failed", {
            accountId,
            error: e instanceof Error ? e.message : "unknown",
          });
        }
      }
      if (organizations) info("organization owners backfilled", { organizations, owners });
      return { organizations, owners };
    }),
);

export const _orgOwnerBackfill = new CronJob("tenancy-org-owner-backfill", {
  title: "Organisations with no member: the user owning every academy becomes owner",
  every: "6h",
  endpoint: backfillOrganizationOwners,
});

export const _orgRollups = new CronJob("tenancy-org-rollups", {
  title: "Organisation home: refresh dirty and hour-old academy roll-ups",
  every: "10m",
  endpoint: refreshStaleRollups,
});
