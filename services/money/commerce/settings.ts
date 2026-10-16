import {
  DEFAULT_DUNNING_POLICY,
  DEFAULT_FREEZE_POLICY,
  DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR,
  DEFAULT_SIBLING_RULE,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { settings } from "~encore/clients";

import { createModuleSettings, tenantUuidOf } from "../../lib/module-settings";
import { getOrm } from "./orm";
import type { CommerceSettingsWire } from "./wire";

export type Settings = Omit<CommerceSettingsWire, "can">;

export const DEFAULT_SETTINGS: Settings = {
  currency: "AED",
  refundApprovalThreshold: {
    amountMinor: DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR,
    currency: "AED",
  },
  sibling: { ...DEFAULT_SIBLING_RULE },
  freeze: { ...DEFAULT_FREEZE_POLICY },
  dunning: {
    reminderDays: [...DEFAULT_DUNNING_POLICY.reminderDays],
    retryDays: [...DEFAULT_DUNNING_POLICY.retryDays],
    suspendAfterDays: DEFAULT_DUNNING_POLICY.suspendAfterDays,
  },
  prorateFirstPeriod: true,
  maxInstalments: 6,
  makeUpCreditExpiryDays: 90,
  invoiceDueDays: 7,
  numbering: { invoicePrefix: "INV", creditNotePrefix: "CN", orderPrefix: "ORD" },
};

/** The stored shape: `makeUpCreditExpiryDays` is a whole number, 0 = never expires. */
type Stored = Omit<Settings, "makeUpCreditExpiryDays"> & { makeUpCreditExpiryDays: number };

const FIELDS = [
  "currency",
  "refundApprovalThreshold",
  "sibling",
  "freeze",
  "dunning",
  "prorateFirstPeriod",
  "maxInstalments",
  "makeUpCreditExpiryDays",
  "invoiceDueDays",
  "numbering",
] as const satisfies readonly (keyof Stored)[];

const toStored = (s: Settings): Stored => ({
  ...s,
  makeUpCreditExpiryDays: s.makeUpCreditExpiryDays ?? 0,
});
const fromStored = (s: Stored): Settings => ({
  ...s,
  makeUpCreditExpiryDays: s.makeUpCreditExpiryDays > 0 ? s.makeUpCreditExpiryDays : null,
});

/*
 * Commerce's academy settings are the `commerce.*` keys of the Settings Service (spec 049,
 * task 9; ./settings-definitions.ts). The academy's former `commerce_settings` row is copied
 * there on its first read and deleted (lib/module-settings.ts); the table stays only until
 * every academy has been read once.
 */
export const settingsStore = createModuleSettings<Stored>({
  module: "commerce",
  fields: FIELDS,
  defaults: () => toStored(DEFAULT_SETTINGS),
  port: {
    // Encore wants the client called here, not passed around.
    tenantValuesInternal: (r) => settings.tenantValuesInternal(r),
    importLegacyOverrides: (r) => settings.importLegacyOverrides(r),
  },
  systemActor: "system:commerce-move",
  // Read on most requests; this service's own writes and `settings-changed` (settings-cache.ts) drop it.
  cache: { ttlMs: 15_000 },
  legacy: {
    async peek(em) {
      const [row] = await em.execute<{ settings: Partial<Settings> }[]>(
        `SELECT settings FROM commerce_settings WHERE tenant_id = ?::uuid`,
        [tenantUuidOf(em)],
      );
      if (!row) return null;
      const { makeUpCreditExpiryDays, ...rest } = row.settings;
      return {
        values: {
          ...rest,
          ...(makeUpCreditExpiryDays !== undefined
            ? { makeUpCreditExpiryDays: makeUpCreditExpiryDays ?? 0 }
            : {}),
        },
        updatedBy: null,
      };
    },
    async drop(tenantId) {
      await withTenant(await getOrm(), { tenantID: tenantId }, (own) =>
        own.execute(`DELETE FROM commerce_settings WHERE tenant_id = ?::uuid`, [tenantUuidOf(own)]),
      );
    },
  },
});

/** The academy's effective commerce settings (defaults where nothing is stored). */
export async function loadSettings(em: EntityManager): Promise<Settings> {
  return fromStored((await settingsStore.read(em)).values);
}

/**
 * Save `next` as `by` (`usr_…`): only the fields that differ from `before` are written, each
 * as one Setting Value with its own history row.
 */
export async function saveSettings(
  em: EntityManager,
  before: Settings,
  next: Settings,
  by: string,
): Promise<void> {
  await settingsStore.write(
    em,
    { values: toStored(before), version: 0, updatedBy: null, updatedAt: null },
    toStored(next),
    by,
  );
}

/** Gapless per-tenant document number, taken inside the write's transaction. */
export async function nextNumber(
  em: EntityManager,
  kind: "invoice" | "credit_note" | "debit_note" | "order" | "case",
  prefix: string,
): Promise<string> {
  const rows = await em.execute<{ n: string }[]>(
    `INSERT INTO counters (tenant_id, kind, next)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 1)
     ON CONFLICT (tenant_id, kind) DO UPDATE SET next = counters.next + 1
     RETURNING next::text AS n`,
    [kind],
  );
  return `${prefix}-${String(rows[0]!.n).padStart(5, "0")}`;
}
