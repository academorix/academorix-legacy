import { DEFAULT_EXPENSE_POLICY } from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Finance settings (expense policy and the academy's WPS employer ids) as `finance.*` keys —
 * spec 049's Definitions File: data and pure validators only. The values live in the Settings
 * Service; `./settings.ts` reads and writes them.
 *
 * Every key is `operatorOnly`: the one editor is finance's own `PATCH /finance/settings`
 * (`expenses.manage`, its own validation, its own audit), which writes through the settings
 * service's system move; the generic `PUT /settings/values` stays closed to academy members.
 * The WPS ids identify the academy as an employer, not a person; the bank details of staff
 * stay in `pay_profiles`.
 */

const OWNED = {
  scopes: ["tenant"],
  operatorOnly: true,
  permission: { tenant: "settings.tenant.edit" },
  // Read by `expenses.manage` staff (as `GET /finance/settings` was); not by every member.
  sensitivity: "pii",
  viewPermission: "expenses.manage",
  page: "finance",
  group: "expenses",
  surfaces: ["console"],
} as const;

const minor = (v: unknown) =>
  Number.isSafeInteger(v) && (v as number) >= 0 ? null : "must be whole minor units, zero or more";

export default defineSettings("finance", {
  "finance.approvalThresholdMinor": {
    type: "integer",
    default: DEFAULT_EXPENSE_POLICY.approvalThresholdMinor,
    ...OWNED,
    i18n: { label: "setting.finance.approvalThresholdMinor" },
    order: 1,
    validate: minor,
  },
  "finance.receiptRequiredOverMinor": {
    type: "integer",
    default: DEFAULT_EXPENSE_POLICY.receiptRequiredOverMinor,
    ...OWNED,
    i18n: { label: "setting.finance.receiptRequiredOverMinor" },
    order: 2,
    validate: minor,
  },
  "finance.wpsEmployerId": {
    type: "string",
    default: "", // "" = not set (settings.ts answers null)
    ...OWNED,
    i18n: { label: "setting.finance.wpsEmployerId" },
    group: "payroll",
    order: 1,
    validate: (v) => (v === "" || /^\d{13}$/.test(String(v)) ? null : "must be 13 digits"),
  },
  "finance.wpsEmployerRoutingCode": {
    type: "string",
    default: "", // "" = not set (settings.ts answers null)
    ...OWNED,
    i18n: { label: "setting.finance.wpsEmployerRoutingCode" },
    group: "payroll",
    order: 2,
    validate: (v) => (v === "" || /^\d{9}$/.test(String(v)) ? null : "must be 9 digits"),
  },
});
