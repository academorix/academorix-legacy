import { DEFAULT_EXPENSE_POLICY } from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

import {
  dailyHoursError,
  holidaysError,
  premiumError,
  ramadanPeriodsError,
  ramadanReductionError,
  restDaysError,
  UAE_HOURS_DEFAULTS,
  weeklyHoursError,
  WEEKDAYS,
} from "./rules-hours";

/*
 * Expenses and payroll settings (spec 049 task 9, row 2.8) as Settings Service keys: data only
 * (the Settings Service's registry and `pnpm settings:gen` import it). They replace the former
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

/** The hours rule (ACA-1346): the academy's own, edited on the generic settings page. */
const HOURS_RULE = {
  permission: { tenant: "payroll.manage" },
  scopes: ["platform", "tenant"],
  sensitivity: "public",
  page: "finance",
  group: "payrollHours",
  surfaces: ["console"],
} as const;

export const wholeMinorError = (v: unknown): string | null =>
  Number.isSafeInteger(v) && (v as number) >= 0
    ? null
    : "Amounts are whole minor units, zero or more";

export const wpsEmployerIdError = (v: unknown): string | null =>
  v === "" || (typeof v === "string" && /^\d{13}$/.test(v)) ? null : "Employer MOL id is 13 digits";

export const wpsRoutingCodeError = (v: unknown): string | null =>
  v === "" || (typeof v === "string" && /^\d{9}$/.test(v)) ? null : "Routing code is 9 digits";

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
  // ACA-1346 (W9), CTO decision 26 Nov: the hourly pay model's overtime rules are academy settings
  // with UAE labour-law defaults (./rules-hours.ts); counsel reads the default table later. Written
  // with payroll.manage; Ops may set the platform default. A premium can't go below the legal default.
  "finance.payroll.hours.dailyHours": {
    ...HOURS_RULE,
    type: "integer",
    default: UAE_HOURS_DEFAULTS.dailyHours,
    validate: dailyHoursError,
    i18n: {
      label: "setting.finance.payroll.hours.dailyHours",
      description: "setting.finance.payroll.hours.dailyHours.description",
    },
    keywords: ["hours", "working day", "overtime", "hourly", "payroll"],
    order: 1,
    ui: { min: 1, max: 12, unit: "setting.unit.hours" },
  },
  "finance.payroll.hours.weeklyHours": {
    ...HOURS_RULE,
    type: "integer",
    default: UAE_HOURS_DEFAULTS.weeklyHours,
    validate: weeklyHoursError,
    i18n: {
      label: "setting.finance.payroll.hours.weeklyHours",
      description: "setting.finance.payroll.hours.weeklyHours.description",
    },
    keywords: ["hours", "week", "overtime", "hourly", "payroll"],
    order: 2,
    ui: { min: 1, max: 72, unit: "setting.unit.hours" },
  },
  "finance.payroll.hours.ramadanReductionHours": {
    ...HOURS_RULE,
    type: "integer",
    default: UAE_HOURS_DEFAULTS.ramadanReductionHours,
    validate: ramadanReductionError,
    i18n: {
      label: "setting.finance.payroll.hours.ramadanReductionHours",
      description: "setting.finance.payroll.hours.ramadanReductionHours.description",
    },
    keywords: ["ramadan", "hours", "shorter day", "payroll"],
    order: 3,
    ui: { min: 0, max: 4, unit: "setting.unit.hours" },
  },
  "finance.payroll.hours.ramadanPeriods": {
    ...HOURS_RULE,
    type: "string[]",
    default: [],
    validate: ramadanPeriodsError,
    i18n: {
      label: "setting.finance.payroll.hours.ramadanPeriods",
      description: "setting.finance.payroll.hours.ramadanPeriods.description",
    },
    keywords: ["ramadan", "dates", "hours", "payroll"],
    order: 4,
  },
  "finance.payroll.hours.overtimePremiumBps": {
    ...HOURS_RULE,
    type: "integer",
    default: UAE_HOURS_DEFAULTS.overtimePremiumBps,
    validate: premiumError(UAE_HOURS_DEFAULTS.overtimePremiumBps),
    i18n: {
      label: "setting.finance.payroll.hours.overtimePremiumBps",
      description: "setting.finance.payroll.hours.overtimePremiumBps.description",
    },
    keywords: ["overtime", "premium", "rate", "payroll"],
    order: 5,
    ui: {
      min: UAE_HOURS_DEFAULTS.overtimePremiumBps,
      max: 20_000,
      unit: "setting.unit.basisPoints",
    },
  },
  "finance.payroll.hours.nightOvertimePremiumBps": {
    ...HOURS_RULE,
    type: "integer",
    default: UAE_HOURS_DEFAULTS.nightOvertimePremiumBps,
    validate: premiumError(UAE_HOURS_DEFAULTS.nightOvertimePremiumBps),
    i18n: {
      label: "setting.finance.payroll.hours.nightOvertimePremiumBps",
      description: "setting.finance.payroll.hours.nightOvertimePremiumBps.description",
    },
    keywords: ["night", "overtime", "premium", "payroll"],
    order: 6,
    ui: {
      min: UAE_HOURS_DEFAULTS.nightOvertimePremiumBps,
      max: 20_000,
      unit: "setting.unit.basisPoints",
    },
  },
  "finance.payroll.hours.restDays": {
    ...HOURS_RULE,
    type: "string[]",
    default: [...UAE_HOURS_DEFAULTS.restDays],
    validate: restDaysError,
    i18n: {
      label: "setting.finance.payroll.hours.restDays",
      description: "setting.finance.payroll.hours.restDays.description",
    },
    keywords: ["rest day", "weekend", "day off", "payroll"],
    order: 7,
    ui: {
      control: "multiselect",
      options: WEEKDAYS.map((d) => ({ id: d, i18n: `setting.option.weekday.${d}` })),
    },
  },
  "finance.payroll.hours.holidays": {
    ...HOURS_RULE,
    type: "string[]",
    default: [...UAE_HOURS_DEFAULTS.holidays],
    validate: holidaysError,
    i18n: {
      label: "setting.finance.payroll.hours.holidays",
      description: "setting.finance.payroll.hours.holidays.description",
    },
    keywords: ["public holiday", "holiday", "eid", "national day", "payroll"],
    order: 8,
  },
  "finance.payroll.hours.restDayRule": {
    ...HOURS_RULE,
    type: "enum",
    default: UAE_HOURS_DEFAULTS.restDayRule,
    i18n: {
      label: "setting.finance.payroll.hours.restDayRule",
      description: "setting.finance.payroll.hours.restDayRule.description",
    },
    keywords: ["rest day", "holiday", "substitute", "premium", "payroll"],
    order: 9,
    ui: {
      options: [
        { id: "premium", i18n: "setting.option.restDayRule.premium" },
        { id: "substitute", i18n: "setting.option.restDayRule.substitute" },
      ],
    },
  },
  "finance.payroll.hours.restDayPremiumBps": {
    ...HOURS_RULE,
    type: "integer",
    default: UAE_HOURS_DEFAULTS.restDayPremiumBps,
    validate: premiumError(UAE_HOURS_DEFAULTS.restDayPremiumBps),
    i18n: {
      label: "setting.finance.payroll.hours.restDayPremiumBps",
      description: "setting.finance.payroll.hours.restDayPremiumBps.description",
    },
    keywords: ["rest day", "holiday", "premium", "payroll"],
    order: 10,
    ui: {
      min: UAE_HOURS_DEFAULTS.restDayPremiumBps,
      max: 20_000,
      unit: "setting.unit.basisPoints",
    },
  },
});
