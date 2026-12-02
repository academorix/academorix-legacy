import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { error as logError } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { alertOnLastAttempt } from "../../../../../../platform/service-kit/account-erased-retry";
import { getOrm } from "../../../database/orm";

/*
 * One member's account erased (`identity.account-erased`), in every academy whose Showcase
 * records name them (`showcase_tenants_of_user`, migration 1: tenant ids only):
 *
 *   CLEARED  who made, changed or confirmed a piece, who added a picture, who queued a render and
 *            who published an output.
 *   KEPT     the pieces, renders and outputs: they are the academy's records. An output carrying a
 *            child goes when that child's consent goes, or with the academy.
 * Idempotent: every statement is guarded by the link it clears.
 */

async function count(em: EntityManager, sql: string, params: unknown[]): Promise<number> {
  const r = await em.execute<{ n: number }[]>(
    `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
    params,
  );
  return r[0]?.n ?? 0;
}

const TENANT = `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`;

/** The erasure of one academy's records naming `u` (a uuid). Exported for tests. */
export async function eraseMemberIn(em: EntityManager, u: string): Promise<number> {
  let n = 0;
  for (const col of ["created_by", "updated_by", "no_athletes_by"])
    n += await count(em, `UPDATE pieces SET ${col} = NULL WHERE ${TENANT} AND ${col} = ?::uuid`, [
      u,
    ]);
  n += await count(
    em,
    `UPDATE piece_sources SET added_by = NULL WHERE ${TENANT} AND added_by = ?::uuid`,
    [u],
  );
  n += await count(
    em,
    `UPDATE render_jobs SET requested_by = NULL WHERE ${TENANT} AND requested_by = ?::uuid`,
    [u],
  );
  n += await count(
    em,
    `UPDATE outputs SET published_by = NULL WHERE ${TENANT} AND published_by = ?::uuid`,
    [u],
  );
  return n;
}

export async function onAccountErased(
  msg: AccountErasedV1,
): Promise<{ tenants: number; rows: number }> {
  if (msg.version !== 1) return { tenants: 0, rows: 0 };
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();
  const found = await withGlobal(orm, (em) =>
    em.execute<{ showcase_tenants_of_user: string }[]>(`SELECT showcase_tenants_of_user(?::uuid)`, [
      u,
    ]),
  );
  let tenants = 0;
  let rows = 0;
  for (const f of found) {
    const tenantID = toPublicId("tenant", f.showcase_tenants_of_user);
    try {
      const n = await withTenant(orm, { tenantID }, (em) => eraseMemberIn(em, u));
      if (n > 0) tenants += 1;
      rows += n;
    } catch (e) {
      logError("showcase member erasure failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e;
    }
  }
  return { tenants, rows };
}

export const _accountErased = new Subscription(accountErased, "showcase-account-erased", {
  handler: async (msg) => {
    await alertOnLastAttempt("showcase-account-erased", msg.userId, () => onAccountErased(msg));
  },
  // ACCOUNT_ERASED_RETRY (service-kit/account-erased-policy.ts): done well inside the 2-day erase margin.
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});
