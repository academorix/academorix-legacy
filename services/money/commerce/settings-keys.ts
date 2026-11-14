import type { CommerceSettingsWire } from "./wire";

/*
 * The commerce settings shape and its Setting Keys, apart from `settings.ts` so the former-row
 * move (`settings-move.ts`) and the reads (`settings.ts`) share them without an import cycle.
 */

export type Settings = Omit<CommerceSettingsWire, "can">;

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
  graceDays: "commerce.dunning.graceDays",
} as const;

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
