import {
  DEFAULT_DUNNING_POLICY,
  DEFAULT_GRACE_DAYS,
  DEFAULT_FREEZE_POLICY,
  DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR,
  DEFAULT_SIBLING_RULE,
} from "@academorix/domain";
import { toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { coded } from "#lib/errors";

import { ensureTenantSettingsMoved } from "../services/settings-move.service";
import { dropTenantValues, tenantValues } from "../listeners/settings-read.listener";
import { SETTING_KEYS, type Settings } from "./settings-keys.function";

export { SETTING_KEYS, settingsRows, type Settings } from "./settings-keys.function";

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
    suspendAfterDays: DEFAULT_GRACE_DAYS,
    autopayNoticeDays: 3,
  },
  graceDays: DEFAULT_GRACE_DAYS,
  prorateFirstPeriod: true,
  maxInstalments: 6,
  makeUpCreditExpiryDays: 90,
  invoiceDueDays: 7,
  numbering: { invoicePrefix: "INV", creditNotePrefix: "CN", orderPrefix: "ORD" },
  planRecommendations: false,
  reportingCurrency: null,
};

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
  // Billing day 1 (item 10, review M4): the ONE grace setting gives the suspension day and "Pay by".
  const graceDays = get(SETTING_KEYS.graceDays, int, DEFAULT_GRACE_DAYS);
  return {
    currency,
    refundApprovalThreshold: {
      amountMinor: get(SETTING_KEYS.refundThreshold, int, d.refundApprovalThreshold.amountMinor),
      currency,
    },
    sibling: { ...d.sibling, ...get(SETTING_KEYS.sibling, obj<Settings["sibling"]>, d.sibling) },
    freeze: { ...d.freeze, ...get(SETTING_KEYS.freeze, obj<Settings["freeze"]>, d.freeze) },
    dunning: {
      ...d.dunning,
      ...get(SETTING_KEYS.dunning, obj<Settings["dunning"]>, d.dunning),
      suspendAfterDays: graceDays,
    },
    graceDays,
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
  // The former `commerce_settings` row first (once per academy per process), so an academy the
  // hourly move has not reached yet never reads Registry defaults.
  await ensureTenantSettingsMoved(tenantId);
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
