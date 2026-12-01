import { DEFAULT_EXPENSE_POLICY } from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Expenses and payroll settings (spec 049 task 9, row 2.8) as Settings Service keys: data only
 * (the Settings Service's registry and `pnpm academorix gen settings` import it). They replace the former
 * `finance_settings` row; finance reads them with `settings.tenantValuesInternal` and writes them
 * through `PATCH /finance/settings` (./settings.ts), which keeps the expenses.manage check, the
 * validation and the finance audit entry. `operatorOnly` closes the generic `PUT /settings/values`
 * path for academy members, as marketing does for its own keys.
 *
 * An empty string is "not set" for the two WPS ids (the wire type says `null`).
 */

const OWNED = {
  operatorOnly: true,
  permission: { tenant: "settings.tenant.edit" },
  scopes: ["tenant"],
  sensitivity: "public",
  page: "finance",
  surfaces: ["console"],
  ui: { customPage: "finance" },
} as const;

export const wholeMinorError = (v: unknown): string | null =>
  Number.isSafeInteger(v) && (v as number) >= 0
    ? null
    : "Amounts are whole minor units, zero or more";

export const wpsEmployerIdError = (v: unknown): string | null =>
  v === "" || (typeof v === "string" && /^\d{13}$/.test(v)) ? null : "Employer MOL id is 13 digits";

export const wpsRoutingCodeError = (v: unknown): string | null =>
  v === "" || (typeof v === "string" && /^\d{9}$/.test(v)) ? null : "Routing code is 9 digits";

export const mileageRateError = (v: unknown): string | null =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 100_000
    ? null
    : "The rate a km is whole minor units from 0 to 100000";

export const mileageCategoryError = (v: unknown): string | null =>
  v === "" || (typeof v === "string" && /^exc_[0-9a-z]{26}$/.test(v))
    ? null
    : "Pick an expense category";

export default defineSettings("finance", {
  "finance.expenses.approvalThresholdMinor": {
    ...OWNED,
    type: "integer",
    default: DEFAULT_EXPENSE_POLICY.approvalThresholdMinor,
    validate: wholeMinorError,
    i18n: {
      label: "setting.finance.expenses.approvalThresholdMinor",
      description: "setting.finance.expenses.approvalThresholdMinor.description",
    },
    keywords: ["expense", "approval", "threshold", "owner", "admin"],
    group: "expenses",
    order: 1,
  },
  "finance.expenses.receiptRequiredOverMinor": {
    ...OWNED,
    type: "integer",
    default: DEFAULT_EXPENSE_POLICY.receiptRequiredOverMinor,
    validate: wholeMinorError,
    i18n: {
      label: "setting.finance.expenses.receiptRequiredOverMinor",
      description: "setting.finance.expenses.receiptRequiredOverMinor.description",
    },
    keywords: ["expense", "receipt", "required"],
    group: "expenses",
    order: 2,
  },
  // MS-3 (ACA-814): Ops sets the platform default, an academy may override it (PATCH
  // /finance/settings). Off keeps the earlier behaviour; on, naming a vendor needs expenses.view
  // and a branch manager names only staff in their grants (./claim-payees.ts).
  "finance.expenses.vendorClaimsNeedView": {
    ...OWNED,
    scopes: ["platform", "tenant"],
    type: "boolean",
    default: false,
    i18n: {
      label: "setting.finance.expenses.vendorClaimsNeedView",
      description: "setting.finance.expenses.vendorClaimsNeedView.description",
    },
    keywords: ["expense", "vendor", "claim", "branch", "staff"],
    group: "expenses",
    order: 3,
  },
  // Mileage claims (ACA-1507, behind the flag `finance.mileageClaims`): the academy's rate a km in
  // whole minor units of its reporting currency (0 = no mileage) and the expense category a claim
  // is booked to; written through `PUT /finance/mileage` (expenses.manage), which checks the
  // category and audits the change.
  "finance.mileage.ratePerKmMinor": {
    ...OWNED,
    type: "integer",
    default: 0,
    validate: mileageRateError,
    i18n: {
      label: "setting.finance.mileage.ratePerKmMinor",
      description: "setting.finance.mileage.ratePerKmMinor.description",
    },
    keywords: ["mileage", "rate", "km", "travel", "claim"],
    group: "expenses",
    order: 4,
  },
  "finance.mileage.categoryId": {
    ...OWNED,
    type: "string",
    default: "",
    validate: mileageCategoryError,
    i18n: {
      label: "setting.finance.mileage.categoryId",
      description: "setting.finance.mileage.categoryId.description",
    },
    keywords: ["mileage", "category", "travel"],
    group: "expenses",
    order: 5,
  },
  "finance.payroll.wpsEmployerId": {
    ...OWNED,
    type: "string",
    default: "",
    validate: wpsEmployerIdError,
    i18n: {
      label: "setting.finance.payroll.wpsEmployerId",
      description: "setting.finance.payroll.wpsEmployerId.description",
    },
    keywords: ["wps", "mol", "employer", "payroll"],
    group: "payroll",
    order: 1,
  },
  "finance.payroll.wpsEmployerRoutingCode": {
    ...OWNED,
    type: "string",
    default: "",
    validate: wpsRoutingCodeError,
    i18n: {
      label: "setting.finance.payroll.wpsEmployerRoutingCode",
      description: "setting.finance.payroll.wpsEmployerRoutingCode.description",
    },
    keywords: ["wps", "routing", "bank", "payroll"],
    group: "payroll",
    order: 2,
  },
});
