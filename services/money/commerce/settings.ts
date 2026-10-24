import {
  DEFAULT_DUNNING_POLICY,
  DEFAULT_FREEZE_POLICY,
  DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR,
  DEFAULT_SIBLING_RULE,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";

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
    autopayNoticeDays: 3,
  },
  prorateFirstPeriod: true,
  maxInstalments: 6,
  makeUpCreditExpiryDays: 90,
  invoiceDueDays: 7,
  numbering: { invoicePrefix: "INV", creditNotePrefix: "CN", orderPrefix: "ORD" },
  planRecommendations: false,
  reportingCurrency: null,
};

export async function loadSettings(em: EntityManager): Promise<Settings> {
  const rows = await em.execute<{ settings: Partial<Settings> }[]>(
    `SELECT settings FROM commerce_settings WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  return { ...DEFAULT_SETTINGS, ...rows[0]?.settings };
}

export async function saveSettings(em: EntityManager, s: Settings): Promise<void> {
  await em.execute(
    `INSERT INTO commerce_settings (tenant_id, settings, updated_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?::jsonb, now())
     ON CONFLICT (tenant_id) DO UPDATE SET settings = EXCLUDED.settings, updated_at = now()`,
    [JSON.stringify(s)],
  );
}

/**
 * Gapless document number per tenant, kind and series (`''` = the academy-wide series; see
 * numbering.ts), taken inside the write's transaction.
 */
export async function nextNumber(
  em: EntityManager,
  kind: "invoice" | "credit_note" | "debit_note" | "order" | "case",
  prefix: string,
  series = "",
): Promise<string> {
  const rows = await em.execute<{ n: string }[]>(
    `INSERT INTO counters (tenant_id, kind, series, next)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, 1)
     ON CONFLICT (tenant_id, kind, series) DO UPDATE SET next = counters.next + 1
     RETURNING next::text AS n`,
    [kind, series],
  );
  return `${prefix}-${String(rows[0]!.n).padStart(5, "0")}`;
}
