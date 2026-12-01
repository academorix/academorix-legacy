import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { alertOnLastAttempt } from "../../../../../../platform/service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8), in every academy that holds
 * portrait records naming them (`mediaday_tenants_of_user`, migration 1: tenant ids only):
 *
 *   CLEARED  `portrait_jobs.requested_by` and `portrait_events.actor_id` where the erased person
 *            was the staff member who asked for, or cancelled, a portrait.
 *   KEPT     the jobs, their events and the portraits themselves: they are the ATHLETE's records,
 *            and the athlete record stays when a login is erased (people keeps it, clearing only
 *            the login link). A portrait goes when the athlete's photo or AI-portrait consent is
 *            withdrawn (MD-7, `purge.ts`), with the athlete (tenant erasure) and with the academy.
 * Idempotent: a redelivery changes nothing (every statement is guarded by the link it clears).
 */

export interface MediadayErasureCounts {
  jobsCleared: number;
  eventsCleared: number;
}

async function count(em: EntityManager, sql: string, params: unknown[]): Promise<number> {
  const r = await em.execute<{ n: number }[]>(
    `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
    params,
  );
  return r[0]?.n ?? 0;
}

const TENANT = `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`;

/** The erasure of one academy's records naming `u` (a uuid). Exported for tests. */
export async function eraseMemberIn(em: EntityManager, u: string): Promise<MediadayErasureCounts> {
  const jobsCleared = await count(
    em,
    `UPDATE portrait_jobs SET requested_by = NULL, updated_at = now()
      WHERE ${TENANT} AND requested_by = ?::uuid`,
    [u],
  );
  const eventsCleared = await count(
    em,
    `UPDATE portrait_events SET actor_id = NULL WHERE ${TENANT} AND actor_id = ?::uuid`,
    [u],
  );
  return { jobsCleared, eventsCleared };
}

export async function onAccountErased(
  msg: AccountErasedV1,
): Promise<{ tenants: number; rows: number }> {
  if (msg.version !== 1) return { tenants: 0, rows: 0 };
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();
  const found = await withGlobal(orm, (em) =>
    em.execute<{ mediaday_tenants_of_user: string }[]>(`SELECT mediaday_tenants_of_user(?::uuid)`, [
      u,
    ]),
  );
  let tenants = 0;
  let rows = 0;
  for (const f of found) {
    const tenantID = toPublicId("tenant", f.mediaday_tenants_of_user);
    try {
      const c = await withTenant(orm, { tenantID }, (em) => eraseMemberIn(em, u));
      const n = c.jobsCleared + c.eventsCleared;
      if (n > 0) tenants += 1;
      rows += n;
    } catch (e) {
      logError("mediaday member erasure failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e;
    }
  }
  return { tenants, rows };
}

export const _accountErased = new Subscription(accountErased, "mediaday-account-erased", {
  handler: async (msg) => {
    await alertOnLastAttempt("mediaday-account-erased", msg.userId, () => onAccountErased(msg));
  },
  // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});
