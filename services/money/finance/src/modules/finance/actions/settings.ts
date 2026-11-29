import { DEFAULT_EXPENSE_POLICY } from "@academorix/domain";
import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { settings } from "~encore/clients";

import { guard } from "../../../../../../lib/errors";
import { legacySettingsDeleteOn, unsavedLegacyRows } from "../../../../../../lib/legacy-settings";
import { getOrm } from "../../../database/orm";
import type { FinanceSettings } from "../services/present";

/*
 * Expenses and payroll settings live in the Settings Service (spec 049, row 2.8): the `finance.*`
 * keys in ./settings-definitions.ts. Read with the academy's own tenant (`tenantValuesInternal`),
 * written as the saving member through settings' system move (`importLegacyOverrides`, actor = the
 * member) after finance's own permission check and validation; finance audits the change.
 *
 * The data move: an academy's former `finance_settings` row is the read fallback until moved. It
 * is copied into Setting Values on its first read (or by `moveFinanceSettings` for every academy
 * at once), then deleted once the platform switch `platform.legacySettings.delete.enabled` is on
 * (off by default: the row stays and only keys not saved yet are copied). The copy is idempotent (an equal value is left alone), so two reads
 * racing move it once.
 */

const KEYS = {
  approvalThresholdMinor: "finance.expenses.approvalThresholdMinor",
  receiptRequiredOverMinor: "finance.expenses.receiptRequiredOverMinor",
  vendorClaimsNeedView: "finance.expenses.vendorClaimsNeedView",
  wpsEmployerId: "finance.payroll.wpsEmployerId",
  wpsEmployerRoutingCode: "finance.payroll.wpsEmployerRoutingCode",
} as const satisfies Record<keyof FinanceSettings, string>;

const FIELDS = Object.keys(KEYS) as (keyof FinanceSettings)[];

const minor = (v: unknown, fallback: number): number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : fallback;
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** Setting Value → field, with the declared defaults when nothing usable is stored. */
export function settingsFrom(entries: readonly { key: string; value: unknown }[]): FinanceSettings {
  const v = (k: string) => entries.find((e) => e.key === k)?.value;
  return {
    approvalThresholdMinor: minor(
      v(KEYS.approvalThresholdMinor),
      DEFAULT_EXPENSE_POLICY.approvalThresholdMinor,
    ),
    receiptRequiredOverMinor: minor(
      v(KEYS.receiptRequiredOverMinor),
      DEFAULT_EXPENSE_POLICY.receiptRequiredOverMinor,
    ),
    // The platform default (Ops) is already folded in by `tenantValuesInternal`.
    vendorClaimsNeedView: v(KEYS.vendorClaimsNeedView) === true,
    wpsEmployerId: text(v(KEYS.wpsEmployerId)),
    wpsEmployerRoutingCode: text(v(KEYS.wpsEmployerRoutingCode)),
  };
}

async function currentTenant(em: EntityManager): Promise<string | null> {
  const [row] = await em.execute<{ t: string | null }[]>(
    `SELECT NULLIF(current_setting('app.tenant_id', true), '')::text AS t`,
  );
  return row?.t ?? null;
}

/** Copy one academy's former row into Setting Values, then drop it (its own committed step). */
async function moveRow(tenantUuid: string, values: Partial<FinanceSettings>): Promise<void> {
  const tenantId = toPublicId("tenant", tenantUuid);
  const all = FIELDS.filter((f) => values[f] !== undefined).map((f) => ({
    layer: "tenant" as const,
    tenantId,
    key: KEYS[f],
    value: values[f] ?? "",
  }));
  // Launch batch G: the delete is off until the owner turns it on. While it is off the row stays,
  // so only keys the academy has not saved yet are copied (a value saved since is kept).
  const read = (req: { tenantId: string; prefix: string }) => settings.tenantValuesInternal(req);
  const drop = await legacySettingsDeleteOn(read, tenantId);
  const rows = drop ? all : await unsavedLegacyRows(read, tenantId, ["finance."], all);
  if (rows.length) await settings.importLegacyOverrides({ rows, actor: "system:finance-move" });
  if (!drop) return;
  // Its own committed step: the import above is already committed in settings, so a rollback of
  // the caller's transaction must not bring the row back (a later read would re-import it over a
  // value saved since).
  await withTenant(await getOrm(), { tenantID: tenantId }, (own) =>
    own.execute(`DELETE FROM finance_settings WHERE tenant_id = ?::uuid`, [tenantUuid]),
  );
}

async function moveLegacyRow(em: EntityManager, tenantUuid: string): Promise<void> {
  const [row] = await em.execute<{ settings: Partial<FinanceSettings> }[]>(
    `SELECT settings FROM finance_settings WHERE tenant_id = ?::uuid`,
    [tenantUuid],
  );
  if (row) await moveRow(tenantUuid, row.settings);
}

/** The academy's effective finance settings (defaults where nothing is stored). */
export async function loadSettings(em: EntityManager): Promise<FinanceSettings> {
  const tenantUuid = await currentTenant(em);
  if (!tenantUuid) return settingsFrom([]);
  await moveLegacyRow(em, tenantUuid);
  const { entries } = await settings.tenantValuesInternal({
    tenantId: toPublicId("tenant", tenantUuid),
    prefix: "finance.",
  });
  return settingsFrom(entries);
}

/** Write the changed keys as `by` (a `usr_…`); answers the values now in effect. */
export async function writeSettings(
  em: EntityManager,
  patch: Partial<FinanceSettings>,
  by: string,
): Promise<FinanceSettings> {
  const current = await loadSettings(em);
  const tenantUuid = await currentTenant(em);
  if (!tenantUuid) return current;
  const tenantId = toPublicId("tenant", tenantUuid);
  const rows = FIELDS.filter((f) => patch[f] !== undefined && patch[f] !== current[f]).map((f) => ({
    layer: "tenant" as const,
    tenantId,
    key: KEYS[f],
    value: patch[f] ?? "",
  }));
  if (rows.length) await settings.importLegacyOverrides({ rows, actor: by });
  return { ...current, ...patch };
}

/**
 * Data move for every academy still holding a `finance_settings` row (operators, the rollout):
 * `POST /internal/finance/move-settings`. Idempotent; answers how many academies were moved and
 * how many rows are left.
 */
export const moveFinanceSettings = api(
  { expose: false, method: "POST", path: "/internal/finance/move-settings" },
  async (req: { limit?: number }): Promise<{ moved: number; remaining: number }> =>
    guard(async () => {
      const limit = Math.min(Math.max(req.limit ?? 200, 1), 1000);
      const orm = await getOrm();
      const rows = await withGlobal(orm, (em) =>
        em.execute<{ tenant_id: string; settings: Partial<FinanceSettings> }[]>(
          `SELECT tenant_id, settings FROM finance_settings ORDER BY tenant_id LIMIT ?`,
          [limit],
        ),
      );
      for (const r of rows) await moveRow(r.tenant_id, r.settings);
      const [left] = await withGlobal(orm, (em) =>
        em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM finance_settings`),
      );
      return { moved: rows.length, remaining: Number(left?.n ?? 0) };
    }),
);
