import {
  DEFAULT_DUNNING_POLICY,
  DEFAULT_FREEZE_POLICY,
  DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR,
  DEFAULT_SIBLING_RULE,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Commerce settings (invoicing & payments) as `commerce.*` keys — spec 049's Definitions File:
 * data and pure validators only (the Settings Service's registry and `pnpm settings:gen` import
 * it). The values live in the Settings Service; `./settings.ts` reads and writes them.
 *
 * Every key is `operatorOnly`: the one editor is commerce's own `PATCH /commerce/admin/settings`
 * (`tax.manage`, its own validation, its own audit), which writes through the settings
 * service's system move. That closes the generic `PUT /settings/values` path to academy members;
 * the validators below still bound what an operator may write there.
 */

const OWNED = {
  scopes: ["tenant"],
  operatorOnly: true,
  permission: { tenant: "settings.tenant.edit" },
  // Read by `finance.manage` staff (as `GET /commerce/admin/settings` was); not by every member.
  sensitivity: "pii",
  viewPermission: "finance.manage",
  page: "commerce",
  surfaces: ["console"],
} as const;

/** Commerce's own defaults, the same values the old `DEFAULT_SETTINGS` carried. */
export const COMMERCE_DEFAULT_CURRENCY = "AED";
export const COMMERCE_DEFAULT_NUMBERING = {
  invoicePrefix: "INV",
  creditNotePrefix: "CN",
  orderPrefix: "ORD",
};

const DOC_PREFIX = /^[A-Z0-9]{2,6}$/;
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const wholeNonNegative = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0;
const wholeList = (v: unknown) => Array.isArray(v) && v.every((n) => Number.isSafeInteger(n));

export default defineSettings("commerce", {
  "commerce.currency": {
    type: "string",
    default: COMMERCE_DEFAULT_CURRENCY,
    ...OWNED,
    i18n: { label: "setting.commerce.currency" },
    group: "invoicing",
    order: 1,
    validate: (v) => (/^[A-Z]{3}$/.test(String(v)) ? null : "must be an ISO 4217 code"),
  },
  "commerce.refundApprovalThreshold": {
    type: "money",
    default: { amountMinor: DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR, currency: "AED" },
    ...OWNED,
    i18n: { label: "setting.commerce.refundApprovalThreshold" },
    group: "refunds",
    order: 1,
    validate: (v) =>
      wholeNonNegative((v as { amountMinor?: unknown }).amountMinor)
        ? null
        : "must be whole minor units, zero or more",
  },
  "commerce.sibling": {
    type: "json",
    default: { ...DEFAULT_SIBLING_RULE },
    ...OWNED,
    i18n: { label: "setting.commerce.sibling" },
    group: "discounts",
    order: 1,
    validate: (v) =>
      isObj(v) && wholeNonNegative(v.secondChildBps) && wholeNonNegative(v.thirdPlusBps)
        ? null
        : "needs secondChildBps and thirdPlusBps (whole basis points)",
  },
  "commerce.freeze": {
    type: "json",
    default: { ...DEFAULT_FREEZE_POLICY },
    ...OWNED,
    i18n: { label: "setting.commerce.freeze" },
    group: "memberships",
    order: 1,
    validate: (v) =>
      isObj(v) &&
      wholeNonNegative(v.minDays) &&
      wholeNonNegative(v.maxDays) &&
      wholeNonNegative(v.maxDaysPerYear) &&
      wholeNonNegative(v.noticeDays)
        ? null
        : "needs minDays, maxDays, maxDaysPerYear and noticeDays (whole days)",
  },
  "commerce.dunning": {
    type: "json",
    default: {
      reminderDays: [...DEFAULT_DUNNING_POLICY.reminderDays],
      retryDays: [...DEFAULT_DUNNING_POLICY.retryDays],
      suspendAfterDays: DEFAULT_DUNNING_POLICY.suspendAfterDays,
    },
    ...OWNED,
    i18n: { label: "setting.commerce.dunning" },
    group: "dunning",
    order: 1,
    validate: (v) =>
      isObj(v) &&
      wholeList(v.reminderDays) &&
      wholeList(v.retryDays) &&
      wholeNonNegative(v.suspendAfterDays)
        ? null
        : "needs reminderDays, retryDays and suspendAfterDays",
  },
  "commerce.prorateFirstPeriod": {
    type: "boolean",
    default: true,
    ...OWNED,
    i18n: { label: "setting.commerce.prorateFirstPeriod" },
    group: "memberships",
    order: 2,
  },
  "commerce.maxInstalments": {
    type: "integer",
    default: 6,
    ...OWNED,
    i18n: { label: "setting.commerce.maxInstalments" },
    group: "invoicing",
    order: 3,
    ui: { min: 2, max: 12 },
  },
  "commerce.makeUpCreditExpiryDays": {
    type: "integer",
    default: 90,
    ...OWNED,
    i18n: { label: "setting.commerce.makeUpCreditExpiryDays" },
    group: "memberships",
    order: 3,
    /** 0 = a make-up credit never expires (the service answers `null`). */
    ui: { min: 0, max: 3650 },
  },
  "commerce.invoiceDueDays": {
    type: "integer",
    default: 7,
    ...OWNED,
    i18n: { label: "setting.commerce.invoiceDueDays" },
    group: "invoicing",
    order: 2,
    ui: { min: 0, max: 365 },
  },
  "commerce.numbering": {
    type: "json",
    default: { ...COMMERCE_DEFAULT_NUMBERING },
    ...OWNED,
    i18n: { label: "setting.commerce.numbering" },
    group: "invoicing",
    order: 4,
    validate: (v) =>
      isObj(v) &&
      [v.invoicePrefix, v.creditNotePrefix, v.orderPrefix].every(
        (p) => typeof p === "string" && DOC_PREFIX.test(p),
      )
        ? null
        : "document number prefixes are 2–6 capital letters or digits",
  },
});
