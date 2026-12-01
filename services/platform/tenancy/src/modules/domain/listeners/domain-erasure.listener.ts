import { toPublicId, tryFromPublicId, withGlobal, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { alertOnLastAttempt } from "../../../../../service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * One member's account erased (`identity.account-erased`): the name stored on a custom domain they
 * added ("Added … by Mariam Saleh", `custom_domains.created_by_name`, kept as it was then) is cleared
 * in every academy (audit 16 Nov; ADR 0030: a name is read per request or not kept). The id stays
 * (`created_by`, an id only) and the domain keeps working; the console shows "Added by a former
 * member" for a domain with no name. Idempotent, per academy through `withTenant` (RLS).
 */
export async function onAccountErasedDomains(msg: AccountErasedV1): Promise<{ domains: number }> {
  if (msg.version !== 1) return { domains: 0 };
  const uuid = tryFromPublicId("user", msg.userId);
  if (!uuid) return { domains: 0 };
  const orm = await getOrm();
  const tenants = await withGlobal(orm, (em) =>
    // guard-queries: global the tenant registry (ids only) to visit each academy under its RLS.
    em.execute<{ id: string }[]>(`SELECT id::text AS id FROM tenants`),
  );
  let domains = 0;
  for (const { id } of tenants) {
    domains += await withTenant(orm, { tenantID: toPublicId("tenant", id) }, async (em) => {
      const rows = await em.execute<{ n: number }[]>(
        `WITH u AS (UPDATE custom_domains SET created_by_name = NULL
                     WHERE created_by = ? AND created_by_name IS NOT NULL RETURNING 1)
         SELECT count(*)::int AS n FROM u`,
        [uuid],
      );
      return rows[0]?.n ?? 0;
    });
  }
  return { domains };
}

export const _domainAccountErased = new Subscription(
  accountErased,
  "tenancy-domain-account-erased",
  {
    handler: async (m) => {
      await alertOnLastAttempt("tenancy-domain-account-erased", m.userId, () =>
        onAccountErasedDomains(m),
      );
    },
    // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
    retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
  },
);
