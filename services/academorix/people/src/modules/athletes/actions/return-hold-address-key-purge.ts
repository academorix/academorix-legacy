/**
 * @file return-hold-address-key-purge.ts
 * @description The 12-month retention of a guardian return hold's address key (ACA-2769 k1,
 * SAFEGUARDING + privacy, CTO 1 Dec 2026). The daily cron `people-return-hold-address-key-purge`
 * clears every key past its expiry (`address_key_expires_at`, 12 months after the hold opened):
 * the key and its version go, the hold row stays (ids, a time and a category; no personal data)
 * and from then on matches no one. The expiry stays as the record that a key existed, so the row
 * is never keyed again.
 *
 * Idempotent (a second run finds nothing), batched (`PURGE_BATCH` rows per statement), RLS-safe
 * (only the list of academies is read under the migration bypass the holds table's policy admits,
 * ids only, as the website-lead purge does; each academy's keys are cleared inside its own tenant
 * transaction) and audited: one `guardian.return_keys_purged` line per academy per run (the
 * academy's id and a count, never a key, an address or a person), sent BEFORE the transaction
 * commits, so a key never goes without its record (the next run retries).
 *
 * Purpose: the retention end of the address key.
 * Boundary: ids and counts only in logs and audit.
 * Runtime: Encore service (people).
 * Governing contract: Linear ACA-2769; services/academorix/people/AGENTS.md (PII, retention).
 */
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, info } from "encore.dev/log";

import { guard } from "../../../../../../platform/service-kit/errors";
import { recordSystemAudit } from "../../people/functions/audit-publish.function";
import { tenantRoot } from "../services/core.service";
import { getOrm } from "../../../database/orm";
import { ADDRESS_KEY_RETENTION_MONTHS } from "./return-hold-address-key-rule";

/** Keys cleared per statement (a batch). */
export const PURGE_BATCH = 500;

/** The audit actor's name for the purge. */
const SYSTEM = "Guardian return hold retention";

/**
 * Academies holding an address key past its expiry (ids only; the one cross-academy read, under
 * the bypass the holds table's policy admits, as the website-lead purge does).
 */
async function tenantsWithExpiredAddressKeys(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string }[]>(
      `SELECT DISTINCT tenant_id::text AS tenant_id FROM guardian_return_holds
        WHERE address_key IS NOT NULL AND address_key_expires_at <= now()`,
    );
  });
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/**
 * One academy: clear its expired address keys in batches inside its own tenant transaction (RLS),
 * then one audit line with the count before the commit. Only keys whose expiry has passed are
 * touched; a live key is never cleared here.
 *
 * @param tenantId - The academy (`ten_…`).
 * @returns How many keys were cleared.
 */
export async function purgeExpiredAddressKeysOf(tenantId: string): Promise<number> {
  const orm = await getOrm();
  const root = await tenantRoot(tenantId);
  const tenantUuid = fromPublicId("tenant", tenantId);
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    let total = 0;
    for (;;) {
      const cleared = await em.execute<{ user_id: string }[]>(
        `UPDATE guardian_return_holds SET address_key = NULL, address_key_version = NULL
          WHERE tenant_id = ?::uuid AND user_id IN (
            SELECT user_id FROM guardian_return_holds
             WHERE tenant_id = ?::uuid AND address_key IS NOT NULL
               AND address_key_expires_at <= now()
             LIMIT ? FOR UPDATE SKIP LOCKED)
            AND address_key IS NOT NULL AND address_key_expires_at <= now()
          RETURNING user_id::text AS user_id`,
        [tenantUuid, tenantUuid, PURGE_BATCH],
      );
      total += cleared.length;
      if (cleared.length < PURGE_BATCH) break;
    }
    if (total)
      await recordSystemAudit(tenantId, SYSTEM, {
        action: "guardian.return_keys_purged",
        scopePath: root?.path ?? "root",
        target: { type: "guardian", id: "retention", label: null },
        changes: [
          { field: "keys", after: total, class: "internal" },
          { field: "retentionMonths", after: ADDRESS_KEY_RETENTION_MONTHS, class: "internal" },
        ],
        dedupeKey: `guardian-return-keys-purge:${tenantId}:${new Date().toISOString().slice(0, 10)}`,
      });
    return total;
  });
}

/** `POST /internal/people/return-holds/address-keys/purge` answer: a count only. */
export interface PurgeExpiredAddressKeysWire {
  /** Address keys cleared in this run. */
  cleared: number;
}

/**
 * Daily: clear every address key past its expiry (12 months after its hold opened). Idempotent (a
 * second run finds nothing); one academy's failure leaves the others' run. Counts only.
 */
export const purgeExpiredAddressKeys = api(
  { expose: false, method: "POST", path: "/internal/people/return-holds/address-keys/purge" },
  async (): Promise<PurgeExpiredAddressKeysWire> =>
    guard(async () => {
      let cleared = 0;
      for (const tenantId of await tenantsWithExpiredAddressKeys())
        try {
          cleared += await purgeExpiredAddressKeysOf(tenantId);
        } catch (e) {
          error("return hold address key purge failed for a tenant", {
            tenant: tenantId,
            error: e instanceof Error ? e.message : "unknown",
          });
        }
      if (cleared) info("return hold address keys purged", { cleared });
      return { cleared };
    }),
);

export const _returnHoldAddressKeyPurge = new CronJob("people-return-hold-address-key-purge", {
  title: "Clear guardian return-hold address keys 12 months after the hold opened",
  schedule: "40 2 * * *",
  endpoint: purgeExpiredAddressKeys,
});
