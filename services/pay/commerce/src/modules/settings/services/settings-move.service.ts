import { fromPublicId, withTenant } from "@academorix/db";
import { settings } from "~encore/clients";

import { getOrm } from "../../../database/orm";
import { dropTenantValues, TENANT_PREFIXES } from "../listeners/settings-read.listener";
import {
  graceFromSuspendAfter,
  SETTING_KEYS,
  settingsRows,
  type Settings,
} from "../functions/settings-keys.function";

/*
 * Moves an academy's former `commerce_settings` row into the Settings Service (spec 049 task 9).
 * Idempotent: a key the academy already holds in the Registry (a row version above 0) is never
 * overwritten, so a re-run, or a value saved since, is left alone. Done once per academy
 * (`moved_at`); the table is kept only as the retired source until every row is marked.
 */

/**
 * Rows moved for one academy (0 = nothing to move, or already moved): the former row, then the
 * grace copy (review M4).
 */
export async function moveTenantSettings(tenantId: string): Promise<number> {
  const moved = await moveFormerRow(tenantId);
  return moved + (await moveSuspendAfterDays(tenantId));
}

/**
 * Review M4: ONE grace setting. An academy that set `payments.dunning.policy`'s `suspendAfterDays`
 * keeps its day: it is copied into `commerce.dunning.graceDays` once — only while the academy holds
 * no grace value of its own, so a re-run, or a grace saved since, is left alone. Capped at 60 days,
 * the setting's range (an old 0–365 value would otherwise lock the form). Returns 1 when it copied.
 */
export async function moveSuspendAfterDays(tenantId: string): Promise<number> {
  const [payments, commerce] = await Promise.all(
    ["payments.", "commerce."].map((prefix) => settings.tenantValuesInternal({ tenantId, prefix })),
  );
  const policy = payments!.entries.find((e) => e.key === SETTING_KEYS.dunning);
  const grace = commerce!.entries.find((e) => e.key === SETTING_KEYS.graceDays);
  if (!policy || policy.rowVersion === 0 || (grace && grace.rowVersion > 0)) return 0;
  const days = (policy.value as { suspendAfterDays?: unknown } | null)?.suspendAfterDays;
  if (typeof days !== "number" || !Number.isInteger(days) || days < 0) return 0;
  const value = graceFromSuspendAfter(days);
  await settings.importLegacyOverrides({
    rows: [{ layer: "tenant", tenantId, key: SETTING_KEYS.graceDays, value }],
    actor: "system:commerce-grace-move",
  });
  dropTenantValues(tenantId);
  return 1;
}

async function moveFormerRow(tenantId: string): Promise<number> {
  const orm = await getOrm();
  const [row] = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ settings: Partial<Settings> }[]>(
      `SELECT settings FROM commerce_settings WHERE tenant_id = ?::uuid AND moved_at IS NULL`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
  if (!row) return 0;
  // Fresh read: the cache may predate a value written a moment ago.
  dropTenantValues(tenantId);
  const stored = new Set<string>();
  for (const prefix of TENANT_PREFIXES) {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix });
    for (const e of entries) if (e.rowVersion > 0) stored.add(e.key);
  }
  const rows = settingsRows(tenantId, row.settings).filter((r) => !stored.has(r.key));
  if (rows.length)
    await settings.importLegacyOverrides({ rows, actor: "system:commerce-settings-move" });
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(`UPDATE commerce_settings SET moved_at = now() WHERE tenant_id = ?::uuid`, [
      fromPublicId("tenant", tenantId),
    ]),
  );
  dropTenantValues(tenantId);
  return rows.length;
}

/*
 * Launch batch G: every read of an academy's commerce settings (`settingsFor`) moves its former
 * row first, once per academy per process, so no cron, subscriber or write computes money from
 * Registry defaults for an academy the hourly `commerce-settings-move` has not reached yet. A
 * failed move is not remembered (the next read tries again) and its error reaches the caller:
 * money is never computed from guessed values.
 */
const moved = new Set<string>();
const moving = new Map<string, Promise<void>>();

export async function ensureTenantSettingsMoved(tenantId: string): Promise<void> {
  if (moved.has(tenantId)) return;
  let run = moving.get(tenantId);
  if (!run) {
    run = moveTenantSettings(tenantId)
      .then(() => {
        moved.add(tenantId);
      })
      .finally(() => moving.delete(tenantId));
    moving.set(tenantId, run);
  }
  await run;
}
