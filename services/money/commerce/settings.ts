import {
  DEFAULT_DUNNING_POLICY,
  DEFAULT_FREEZE_POLICY,
  DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR,
  DEFAULT_SIBLING_RULE,
} from "@academorix/domain";
import { toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { coded } from "../../lib/errors";

import { dropTenantValues, tenantValues } from "./settings-read";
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

/** Setting Keys behind each field of `Settings` (the former `commerce_settings` row). */
export const SETTING_KEYS = {
  currency: "currency.default",
  refundThreshold: "refunds.approvalThresholdMinor",
  sibling: "pricing.sibling.rule",
  freeze: "memberships.freeze.policy",
  dunning: "payments.dunning.policy",
  prorate: "billing.prorateFirstPeriod",
  instalments: "payments.instalments.max",
  makeUp: "credits.makeUp.expiryDays",
  dueDays: "invoicing.dueDays",
  invoicePrefix: "invoicing.numbering.invoicePrefix",
  creditNotePrefix: "invoicing.numbering.creditNotePrefix",
  orderPrefix: "invoicing.numbering.orderPrefix",
  recommendations: "recommendations.plans.enabled",
  reporting: "reporting.currency",
} as const;

/** Pure: the academy's `Settings` from its Effective values (a wrong-typed value reads as the default). */
export function settingsFromValues(values: ReadonlyMap<string, unknown>): Settings {
  const d = DEFAULT_SETTINGS;
  const get = <T>(key: string, ok: (v: unknown) => v is T, fallback: T): T => {
    const v = values.get(key);
    return ok(v) ? v : fallback;
  };
  const str = (v: unknown): v is string => typeof v === "string";
  const int = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const bool = (v: unknown): v is boolean => typeof v === "boolean";
  const obj = <T extends object>(v: unknown): v is T =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const currency = get(SETTING_KEYS.currency, str, d.currency);
  const makeUp = get(SETTING_KEYS.makeUp, int, 90);
  const reporting = get(SETTING_KEYS.reporting, str, "");
  return {
    currency,
    refundApprovalThreshold: {
      amountMinor: get(SETTING_KEYS.refundThreshold, int, d.refundApprovalThreshold.amountMinor),
      currency,
    },
    sibling: { ...d.sibling, ...get(SETTING_KEYS.sibling, obj<Settings["sibling"]>, d.sibling) },
    freeze: { ...d.freeze, ...get(SETTING_KEYS.freeze, obj<Settings["freeze"]>, d.freeze) },
    dunning: { ...d.dunning, ...get(SETTING_KEYS.dunning, obj<Settings["dunning"]>, d.dunning) },
    prorateFirstPeriod: get(SETTING_KEYS.prorate, bool, d.prorateFirstPeriod),
    maxInstalments: get(SETTING_KEYS.instalments, int, d.maxInstalments),
    makeUpCreditExpiryDays: makeUp === 0 ? null : makeUp,
    invoiceDueDays: get(SETTING_KEYS.dueDays, int, d.invoiceDueDays),
    numbering: {
      invoicePrefix: get(SETTING_KEYS.invoicePrefix, str, d.numbering.invoicePrefix),
      creditNotePrefix: get(SETTING_KEYS.creditNotePrefix, str, d.numbering.creditNotePrefix),
      orderPrefix: get(SETTING_KEYS.orderPrefix, str, d.numbering.orderPrefix),
    },
    planRecommendations: get(SETTING_KEYS.recommendations, bool, d.planRecommendations),
    reportingCurrency: reporting === "" ? null : reporting,
  };
}

/** The academy's settings, by tenant id (`ten_...`): crons, subscribers, anything without a caller. */
export async function settingsFor(tenantId: string): Promise<Settings> {
  return settingsFromValues(await tenantValues(tenantId));
}

/**
 * The settings of the academy the open transaction was opened for (`app.tenant_id`), read from
 * the Settings Service (spec 049 task 9).
 */
export async function loadSettings(em: EntityManager): Promise<Settings> {
  const [row] = await em.execute<{ t: string | null }[]>(
    `SELECT NULLIF(current_setting('app.tenant_id', true), '') AS t`,
  );
  if (!row?.t)
    throw coded.failedPrecondition(
      "commerce_no_academy_is_selected_for_this_request",
      "No academy is selected for this request",
    );
  return settingsFor(toPublicId("tenant", row.t));
}

/** `importLegacyOverrides` rows for the fields present in `patch` (academy scope). */
export function settingsRows(
  tenantId: string,
  patch: Partial<Settings>,
): { layer: "tenant"; tenantId: string; key: string; value: unknown }[] {
  const rows: { layer: "tenant"; tenantId: string; key: string; value: unknown }[] = [];
  const put = (key: string, value: unknown) => rows.push({ layer: "tenant", tenantId, key, value });
  if (patch.numbering) {
    const n = patch.numbering;
    if (n.invoicePrefix !== undefined) put(SETTING_KEYS.invoicePrefix, n.invoicePrefix);
    if (n.creditNotePrefix !== undefined) put(SETTING_KEYS.creditNotePrefix, n.creditNotePrefix);
    if (n.orderPrefix !== undefined) put(SETTING_KEYS.orderPrefix, n.orderPrefix);
  }
  if (patch.invoiceDueDays !== undefined) put(SETTING_KEYS.dueDays, patch.invoiceDueDays);
  if (patch.currency !== undefined) put(SETTING_KEYS.currency, patch.currency);
  if (patch.refundApprovalThreshold !== undefined)
    put(SETTING_KEYS.refundThreshold, patch.refundApprovalThreshold.amountMinor);
  if (patch.sibling !== undefined) put(SETTING_KEYS.sibling, patch.sibling);
  if (patch.freeze !== undefined) put(SETTING_KEYS.freeze, patch.freeze);
  if (patch.dunning !== undefined) put(SETTING_KEYS.dunning, patch.dunning);
  if (patch.prorateFirstPeriod !== undefined) put(SETTING_KEYS.prorate, patch.prorateFirstPeriod);
  if (patch.maxInstalments !== undefined) put(SETTING_KEYS.instalments, patch.maxInstalments);
  if (patch.makeUpCreditExpiryDays !== undefined)
    put(SETTING_KEYS.makeUp, patch.makeUpCreditExpiryDays ?? 0);
  if (patch.planRecommendations !== undefined)
    put(SETTING_KEYS.recommendations, patch.planRecommendations);
  if (patch.reportingCurrency !== undefined)
    put(SETTING_KEYS.reporting, patch.reportingCurrency ?? "");
  return rows;
}

/** Drop an academy's cached values after a write of ours (the next read sees it at once). */
export const dropCachedSettings = dropTenantValues;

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
