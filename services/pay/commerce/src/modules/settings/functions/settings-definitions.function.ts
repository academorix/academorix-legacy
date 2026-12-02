import {
  BOOKING_POLICY_LIMITS as LIMITS,
  CONNECT_COUNTRIES,
  CONNECT_COUNTRY_CATALOGUE,
  connectCountriesProblem,
  DEFAULT_BOOKING_POLICY as POLICY,
  DEFAULT_DUNNING_POLICY,
  DEFAULT_GRACE_DAYS,
  DEFAULT_FREEZE_POLICY,
  DEFAULT_LOW_UNITS_AT,
  DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR,
  DEFAULT_RESIDENT_PRICING,
  DEFAULT_SIBLING_RULE,
  residentDiscountsError,
  residentProofError,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

import {
  DEFAULT_PAYMENT_PROCESSOR,
  PAYMENT_PROCESSOR_KEY,
  PAYMENT_PROCESSORS,
  paymentProcessorProblem,
} from "../../payment/functions/payment-processor.function";

/*
 * Payment preferences (spec 057 V.25) as spec 049 keys: data only (the Settings Service's registry
 * and `pnpm academorix gen settings` import it). The academy decides whether autopay is offered at all; a
 * guardian turns it on per academy. Enforcing `allowed` when a charge runs is commerce's job.
 *
 * Session entitlements (spec 058 E.8, owner decision 2026-10-18): the booking-policy defaults an
 * academy edits. Publishing a policy version snapshots them (`pricing/policies.ts`); a booking
 * keeps the version it was quoted under.
 */

const EDIT = { tenant: "settings.tenant.edit" } as const;

const policyKey = {
  scopes: ["tenant"],
  permission: EDIT,
  sensitivity: "public",
  page: "payments",
  surfaces: ["console"],
} as const;

/*
 * Sales & billing keys (settings audit 2026-10-18, v1.0 slice 1). Declared here; the consumers
 * move onto them in later slices. Every default is today's behaviour, except
 * `tax.display.prices = inclusive` (owner decision, to confirm with the accountant). A branch
 * (node scope) may override the keys declared with `branch = true`.
 */
const BRANCH = { tenant: "settings.tenant.edit", node: "settings.tenant.edit" } as const;
const sales = (page: string, group: string, order: number, branch = true) =>
  ({
    scopes: branch ? (["tenant", "node"] as const) : (["tenant"] as const),
    permission: branch ? BRANCH : EDIT,
    sensitivity: "public",
    page,
    group,
    order,
    surfaces: ["console"],
  }) as const;
const label = (k: string) => ({ label: `setting.${k}`, description: `setting.${k}.description` });
const opts = (name: string, ids: readonly string[]) =>
  ids.map((id) => ({ id, i18n: `setting.option.${name}.${id}` }));

/** Same rule as the numbering form today (`api-admin.ts`): 2–6 capital letters or digits. */
export const DOC_PREFIX = /^[A-Z0-9]{2,6}$/;
export const docPrefixError = (v: unknown): string | null =>
  typeof v === "string" && DOC_PREFIX.test(v) ? null : "Use 2–6 capital letters or digits";

export const currencyCodeError = (v: unknown): string | null =>
  typeof v === "string" && /^[A-Z]{3}$/.test(v) ? null : "Use a 3-letter ISO 4217 code";

/** Text in the academy's two languages: `{ en?, ar? }`, each at most `max` characters. */
export const bilingualTextError =
  (max: number) =>
  (v: unknown): string | null => {
    if (typeof v !== "object" || v === null || Array.isArray(v))
      return "Enter the text per language";
    for (const [lang, text] of Object.entries(v)) {
      if (lang !== "en" && lang !== "ar") return "Only English and Arabic text";
      if (typeof text !== "string") return "The text must be words";
      if (text.length > max) return `Keep it to ${max} characters`;
    }
    return null;
  };

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const dayList = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length <= 12 && v.every((d) => isInt(d, -60, 365));

/** `pricing.sibling.rule`: the second and third-plus child discounts in basis points. */
export const siblingRuleError = (v: unknown): string | null =>
  isObject(v) && isInt(v.secondChildBps, 0, 10_000) && isInt(v.thirdPlusBps, 0, 10_000)
    ? null
    : "Give both sibling discounts as 0–10000 basis points";

/** `memberships.freeze.policy`: whole days, shortest freeze first. */
export const freezePolicyError = (v: unknown): string | null => {
  if (
    !isObject(v) ||
    !isInt(v.minDays, 0, 365) ||
    !isInt(v.maxDays, 0, 365) ||
    !isInt(v.maxDaysPerYear, 0, 366) ||
    !isInt(v.noticeDays, 0, 90)
  )
    return "Give the freeze rules as whole days";
  return v.minDays > v.maxDays ? "The shortest freeze cannot be longer than the longest" : null;
};

/**
 * `payments.dunning.policy`: reminder and retry offsets and the autopay heads-up. The suspension
 * day is `commerce.dunning.graceDays` (review M4); a `suspendAfterDays` left in an older value is
 * ignored (it was copied into the grace setting once, `settings-move.ts`).
 */
export const dunningPolicyError = (v: unknown): string | null => {
  if (!isObject(v) || !dayList(v.reminderDays) || !dayList(v.retryDays))
    return "Give reminder and retry days as whole-day lists";
  if (v.autopayNoticeDays !== undefined && !isInt(v.autopayNoticeDays, 1, 14))
    return "Autopay heads-up: 1–14 days before the charge";
  return null;
};

/** `commerce.prices.vatIncluded`: business entity id (ent_…) → whether families see VAT-included prices. */
export const vatIncludedError = (v: unknown): string | null => {
  if (!isObject(v)) return "Give a map of business entity to true / false";
  for (const [k, x] of Object.entries(v))
    if (!/^ent_[A-Za-z0-9]{6,40}$/.test(k) || typeof x !== "boolean")
      return "Each entry is a business entity id (ent_…) and true or false";
  return null;
};

/** `trial.sessions`: the free trial sessions per programme (scope path), and the academy default. */
export const trialSessionsError = (v: unknown): string | null => {
  if (!isObject(v) || !isInt(v.default, 0, 10) || !isObject(v.programmes))
    return "Give the default number of trial sessions (0–10) and a programme map";
  for (const [k, n] of Object.entries(v.programmes))
    if (!/^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/.test(k) || !isInt(n, 0, 10))
      return "Each programme is a scope path with 0–10 trial sessions";
  return null;
};

export const reportingCurrencyError = (v: unknown): string | null =>
  v === "" || (typeof v === "string" && /^[A-Z]{3}$/.test(v))
    ? null
    : "Use a 3-letter ISO 4217 code, or leave it empty";

/**
 * The former `commerce_settings` row (spec 049 task 9): the keys below carry what it held beyond
 * numbering, due days, currency and the policy keys above. The hand-written commerce settings
 * pages still render them (`customPage`), saving through the Settings Service.
 */
const former = (order: number, group = "former") =>
  ({
    scopes: ["tenant"] as const,
    permission: EDIT,
    sensitivity: "public",
    page: "payments",
    group,
    order,
    surfaces: ["console"],
    ui: { customPage: "commerce-settings" },
  }) as const;

export const PAYMENT_METHODS = [
  "card",
  "applePay",
  "cash",
  "terminal",
  "payLink",
  "bankTransfer",
  "wallet",
] as const;

export const paymentMethodsError = (v: unknown): string | null =>
  Array.isArray(v) && v.length > 0 ? null : "Keep at least one way to pay";

const prefixKey = (name: string, fallback: string, order: number) => ({
  ...sales("invoices", "numbering", order),
  type: "string" as const,
  default: fallback,
  validate: docPrefixError,
  distinctAcrossNodes: true,
  i18n: label(`invoicing.numbering.${name}`),
  keywords: ["number", "prefix", "invoice", "series"],
});

export default defineSettings("commerce", {
  "invoicing.numbering.invoicePrefix": prefixKey("invoicePrefix", "INV", 1),
  "invoicing.numbering.creditNotePrefix": prefixKey("creditNotePrefix", "CN", 2),
  "invoicing.numbering.orderPrefix": prefixKey("orderPrefix", "ORD", 3),
  "invoicing.numbering.receiptPrefix": prefixKey("receiptPrefix", "RCT", 4),
  // Changing it opens a new series; issued numbers are never renumbered.
  "invoicing.numbering.sequence": {
    ...sales("invoices", "numbering", 5, false),
    type: "enum",
    default: "tenant",
    i18n: label("invoicing.numbering.sequence"),
    keywords: ["number", "series", "counter", "entity", "branch", "TRN"],
    ui: { options: opts("numberingSequence", ["tenant", "entity", "node"]) },
  },
  "invoicing.dueDays": {
    ...sales("invoices", "due", 1),
    type: "integer",
    default: 7,
    i18n: label("invoicing.dueDays"),
    keywords: ["due", "payment terms", "invoice"],
    ui: { min: 0, max: 365, unit: "setting.unit.days" },
  },
  // Spec 058 E.34: brothers and sisters renewing together in one branch share one invoice.
  "invoicing.family.consolidate": {
    ...sales("invoices", "family", 1, false),
    type: "boolean",
    default: false,
    i18n: label("invoicing.family.consolidate"),
    keywords: ["family", "siblings", "one invoice", "consolidated", "household"],
  },
  // ACA-1100 (CN-21c): staff may raise a one-off invoice while the academy is paused (read-only:
  // trial lapsed, closing, unpaid past the threshold). Off = today's rule. A suspended academy never
  // may. The Settings Service keeps every change in its history and audit.
  "commerce.invoices.raiseWhilePaused": {
    ...sales("invoices", "billingPaused", 1, false),
    type: "boolean",
    default: false,
    i18n: label("commerce.invoices.raiseWhilePaused"),
    keywords: ["paused", "read-only", "raise", "invoice", "billing", "suspended", "lapsed"],
  },
  "invoicing.lateFee.mode": {
    ...sales("invoices", "lateFee", 1),
    type: "enum",
    default: "off",
    i18n: label("invoicing.lateFee.mode"),
    keywords: ["late", "fee", "penalty", "overdue"],
    ui: { options: opts("lateFeeMode", ["off", "fixed", "percent"]) },
  },
  "invoicing.lateFee.amountMinor": {
    ...sales("invoices", "lateFee", 2),
    type: "integer",
    default: 0,
    i18n: label("invoicing.lateFee.amountMinor"),
    keywords: ["late", "fee", "amount"],
    ui: { min: 0, max: 100_000_000, unit: "setting.unit.minorUnits" },
  },
  "invoicing.lateFee.percentBps": {
    ...sales("invoices", "lateFee", 3),
    type: "integer",
    default: 0,
    i18n: label("invoicing.lateFee.percentBps"),
    keywords: ["late", "fee", "percent"],
    ui: { min: 0, max: 10_000, unit: "setting.unit.basisPoints" },
  },
  "invoicing.lateFee.graceDays": {
    ...sales("invoices", "lateFee", 4),
    type: "integer",
    default: 7,
    i18n: label("invoicing.lateFee.graceDays"),
    keywords: ["late", "fee", "grace"],
    ui: { min: 0, max: 365, unit: "setting.unit.days" },
  },
  "tax.priceEntry": {
    ...sales("tax", "tax", 1),
    type: "enum",
    default: "net",
    i18n: label("tax.priceEntry"),
    keywords: ["VAT", "tax", "net", "gross", "price"],
    ui: { options: opts("taxPriceEntry", ["net", "gross"]) },
  },
  "tax.display.prices": {
    ...sales("tax", "tax", 2),
    type: "enum",
    default: "inclusive",
    i18n: label("tax.display.prices"),
    keywords: ["VAT", "tax", "inclusive", "exclusive", "price"],
    ui: { options: opts("taxDisplayPrices", ["inclusive", "exclusive"]) },
  },
  "tax.showTaxNumber": {
    ...sales("tax", "tax", 3),
    type: "boolean",
    default: true,
    i18n: label("tax.showTaxNumber"),
    keywords: ["TRN", "VAT number", "tax number", "invoice"],
  },
  "tax.rounding": {
    ...sales("tax", "tax", 4, false),
    type: "enum",
    default: "line",
    i18n: label("tax.rounding"),
    keywords: ["VAT", "tax", "rounding"],
    ui: { options: opts("taxRounding", ["line", "document"]) },
  },
  // Owner decision P-7: which VAT period an erased academy's financial records belong to when
  // the retention sweeps purge them (tenancy snapshots it, `platform/service-kit/vat-period.ts`). UAE default.
  "tax.vat.period": {
    ...sales("tax", "tax", 5, false),
    type: "enum",
    default: "quarterly",
    i18n: label("tax.vat.period"),
    keywords: ["VAT", "tax", "period", "quarterly", "monthly", "return", "filing"],
    ui: { options: opts("taxVatPeriod", ["quarterly", "monthly"]) },
  },
  "currency.default": {
    ...sales("currency", "currency", 1),
    type: "string",
    default: "AED",
    validate: currencyCodeError,
    i18n: label("currency.default"),
    keywords: ["currency", "AED", "SAR", "money"],
  },
  "payments.cash.roundingMinor": {
    ...sales("currency", "currency", 2),
    type: "integer",
    default: 0,
    i18n: label("payments.cash.roundingMinor"),
    keywords: ["cash", "rounding", "desk", "change"],
    ui: { min: 0, max: 1000, unit: "setting.unit.minorUnits" },
  },
  "payments.methods": {
    ...sales("payments", "methods", 1),
    type: "string[]",
    default: [...PAYMENT_METHODS],
    validate: paymentMethodsError,
    i18n: label("payments.methods"),
    keywords: ["card", "cash", "Apple Pay", "bank transfer", "wallet", "pay link", "terminal"],
    ui: { control: "multiselect", options: opts("paymentMethod", PAYMENT_METHODS) },
  },
  // 0 = no window: a refund can be requested at any time (today's behaviour).
  "refunds.requestWindowDays": {
    ...sales("refunds", "refunds", 1),
    type: "integer",
    default: 0,
    i18n: label("refunds.requestWindowDays"),
    keywords: ["refund", "window", "request"],
    ui: { min: 0, max: 365, unit: "setting.unit.days" },
  },
  "memberships.cancel.noticeDays": {
    ...sales("refunds", "memberships", 1),
    type: "integer",
    default: 0,
    i18n: label("memberships.cancel.noticeDays"),
    keywords: ["membership", "cancel", "notice"],
    ui: { min: 0, max: 365, unit: "setting.unit.days" },
  },
  "memberships.cancel.effective": {
    ...sales("refunds", "memberships", 2),
    type: "enum",
    default: "periodEnd",
    i18n: label("memberships.cancel.effective"),
    keywords: ["membership", "cancel", "period end", "immediate"],
    ui: { options: opts("membershipCancelEffective", ["periodEnd", "immediate"]) },
  },
  // Spec 058 E.38: an upgrade (dearer plan, or same price with more sessions) from the desk can
  // apply now — the rest of the cycle invoiced pro rata, the extra sessions granted. Downgrades
  // always wait for the next period. Default: today's behaviour (next period).
  "memberships.upgrade.effective": {
    ...sales("refunds", "memberships", 3),
    type: "enum",
    default: "nextPeriod",
    i18n: label("memberships.upgrade.effective"),
    keywords: ["membership", "upgrade", "plan change", "pro rata", "prorate"],
    ui: { options: opts("membershipUpgradeEffective", ["nextPeriod", "immediate"]) },
  },
  "documents.pdf.footerText": {
    ...sales("documents", "pdf", 1),
    type: "json",
    default: {},
    validate: bilingualTextError(500),
    i18n: label("documents.pdf.footerText"),
    keywords: ["PDF", "footer", "invoice", "legal"],
    ui: { control: "textarea" },
  },
  "documents.policies.refund": {
    ...sales("documents", "policies", 1),
    type: "json",
    default: {},
    validate: bilingualTextError(4000),
    i18n: label("documents.policies.refund"),
    keywords: ["refund", "policy", "checkout", "invoice"],
    ui: { control: "textarea" },
  },
  // Spec 058 E.10 / §5.3: whether a session booking draws on the family's session entitlements
  // (allowance → credits → pay as you go) or only takes a seat. Off by default: an academy turns
  // it on once its plans and packs carry sessions.
  "booking.funding": {
    ...policyKey,
    type: "enum",
    default: "off",
    i18n: {
      label: "setting.booking.funding",
      description: "setting.booking.funding.description",
    },
    keywords: ["booking", "credits", "allowance", "sessions", "pay as you go"],
    group: "booking",
    order: 0,
    ui: {
      options: [
        { id: "off", i18n: "setting.option.bookingFunding.off" },
        { id: "entitlements", i18n: "setting.option.bookingFunding.entitlements" },
      ],
    },
  },
  "booking.cancelWindowHours": {
    ...policyKey,
    type: "integer",
    default: POLICY.cancelWindowHours,
    i18n: {
      label: "setting.booking.cancelWindowHours",
      description: "setting.booking.cancelWindowHours.description",
    },
    keywords: ["cancel", "cancellation", "late", "booking"],
    group: "booking",
    order: 1,
    ui: { ...LIMITS.cancelWindowHours, unit: "setting.unit.hours" },
  },
  "booking.holdMinutes": {
    ...policyKey,
    type: "integer",
    default: POLICY.holdMinutes,
    i18n: {
      label: "setting.booking.holdMinutes",
      description: "setting.booking.holdMinutes.description",
    },
    keywords: ["hold", "reserve", "booking", "seat"],
    group: "booking",
    order: 2,
    ui: { ...LIMITS.holdMinutes, unit: "setting.unit.minutes" },
  },
  "credits.expiryDays": {
    ...policyKey,
    type: "integer",
    default: POLICY.creditExpiryDays,
    i18n: {
      label: "setting.credits.expiryDays",
      description: "setting.credits.expiryDays.description",
    },
    keywords: ["credits", "pack", "expiry", "make-up"],
    group: "credits",
    order: 1,
    ui: { ...LIMITS.creditExpiryDays, unit: "setting.unit.days" },
  },
  // Spec 058 E.36: an excused absence (released by default) can also earn a make-up lot.
  // Spec 058 E.35: brothers and sisters also get the sibling discount on pay-as-you-go sessions.
  "pricing.sibling.payg": {
    ...policyKey,
    type: "boolean",
    default: false,
    i18n: {
      label: "setting.pricing.sibling.payg",
      description: "setting.pricing.sibling.payg.description",
    },
    keywords: ["sibling", "brother", "sister", "family", "pay as you go", "discount"],
    group: "credits",
    order: 4,
  },
  "credits.excusedMakeUp": {
    ...policyKey,
    type: "boolean",
    default: POLICY.excusedMakeUp,
    i18n: {
      label: "setting.credits.excusedMakeUp",
      description: "setting.credits.excusedMakeUp.description",
    },
    keywords: ["make-up", "excused", "absence", "credits"],
    group: "credits",
    order: 3,
  },
  // Spec 058 E.29: tell the payer when a child's usable session units fall to this many (0 = never).
  "credits.lowBalanceAt": {
    ...policyKey,
    type: "integer",
    default: DEFAULT_LOW_UNITS_AT,
    i18n: {
      label: "setting.credits.lowBalanceAt",
      description: "setting.credits.lowBalanceAt.description",
    },
    keywords: ["credits", "low", "balance", "reminder", "sessions left"],
    group: "credits",
    order: 5,
    ui: { min: 0, max: 20, unit: "setting.unit.sessions" },
  },
  "funding.parentOverride": {
    ...policyKey,
    type: "boolean",
    default: POLICY.parentOverride,
    i18n: {
      label: "setting.funding.parentOverride",
      description: "setting.funding.parentOverride.description",
    },
    keywords: ["credits", "pack", "allowance", "pay as you go"],
    group: "credits",
    order: 2,
  },
  "extras.mode": {
    ...policyKey,
    type: "enum",
    default: POLICY.extrasMode,
    i18n: {
      label: "setting.extras.mode",
      description: "setting.extras.mode.description",
    },
    keywords: ["extra", "session", "approval", "charge"],
    group: "booking",
    order: 3,
    ui: {
      options: [
        { id: "preauthorized", i18n: "setting.option.extrasMode.preauthorized" },
        { id: "review", i18n: "setting.option.extrasMode.review" },
        { id: "strict", i18n: "setting.option.extrasMode.strict" },
      ],
    },
  },
  "payg.unpaid": {
    ...policyKey,
    type: "enum",
    default: POLICY.paygUnpaid,
    i18n: {
      label: "setting.payg.unpaid",
      description: "setting.payg.unpaid.description",
    },
    keywords: ["pay as you go", "unpaid", "booking"],
    group: "booking",
    order: 4,
    ui: {
      options: [
        { id: "block", i18n: "setting.option.paygUnpaid.block" },
        { id: "permit", i18n: "setting.option.paygUnpaid.permit" },
      ],
    },
  },
  "payg.mode": {
    ...policyKey,
    type: "enum",
    default: POLICY.paygMode,
    i18n: {
      label: "setting.payg.mode",
      description: "setting.payg.mode.description",
    },
    keywords: ["pay as you go", "online", "arrival", "invoice", "booking"],
    group: "booking",
    order: 5,
    ui: {
      options: [
        { id: "online", i18n: "setting.option.paygMode.online" },
        { id: "on_arrival", i18n: "setting.option.paygMode.on_arrival" },
        { id: "invoice_after", i18n: "setting.option.paygMode.invoice_after" },
      ],
    },
  },
  "revenue.recognition": {
    ...policyKey,
    type: "enum",
    default: "consumption",
    i18n: {
      label: "setting.revenue.recognition",
      description: "setting.revenue.recognition.description",
    },
    keywords: ["revenue", "accounting", "deferred"],
    group: "revenue",
    order: 1,
    ui: {
      options: [
        { id: "consumption", i18n: "setting.option.revenueRecognition.consumption" },
        { id: "invoice", i18n: "setting.option.revenueRecognition.invoice" },
      ],
    },
  },
  "payments.autopay.allowed": {
    type: "boolean",
    // Off until an operator (platform value) or the academy turns it on: no card is charged by the
    // scheduled run for an academy that has not chosen it (money audit, B1).
    default: false,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.payments.autopay.allowed",
      description: "setting.payments.autopay.allowed.description",
    },
    keywords: ["autopay", "card", "automatic"],
    page: "payments",
    group: "autopay",
    order: 1,
    surfaces: ["console"],
  },
  "payments.autopay.enabled": {
    type: "boolean",
    default: false,
    scopes: ["user"],
    permission: {},
    perTenantUser: true,
    sensitivity: "public",
    i18n: {
      label: "setting.payments.autopay.enabled",
      description: "setting.payments.autopay.enabled.description",
    },
    keywords: ["autopay", "card", "automatic"],
    page: "payments",
    group: "autopay",
    order: 2,
    surfaces: ["mobile"],
  },
  "payments.receipts.email": {
    type: "boolean",
    default: true,
    scopes: ["user"],
    permission: {},
    perTenantUser: true,
    sensitivity: "public",
    i18n: {
      label: "setting.payments.receipts.email",
      description: "setting.payments.receipts.email.description",
    },
    keywords: ["receipt", "email", "invoice"],
    page: "payments",
    group: "receipts",
    order: 1,
    surfaces: ["mobile"],
  },
  // Resident pricing (owner decision 2026-10-18): off by default; a discount applies only to an
  // athlete whose identity document is staff-verified and in date (commerce checks it per invoice).
  "pricing.residents.enabled": {
    type: "boolean",
    default: DEFAULT_RESIDENT_PRICING.enabled,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.pricing.residents.enabled",
      description: "setting.pricing.residents.enabled.description",
    },
    keywords: ["resident", "discount", "emirates id", "local"],
    page: "payments",
    group: "residents",
    order: 1,
    surfaces: ["console"],
  },
  "pricing.residents.discounts": {
    type: "json",
    default: DEFAULT_RESIDENT_PRICING.discounts,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    validate: residentDiscountsError,
    i18n: {
      label: "setting.pricing.residents.discounts",
      description: "setting.pricing.residents.discounts.description",
    },
    keywords: ["resident", "discount", "percent", "plan"],
    page: "payments",
    group: "residents",
    order: 2,
    surfaces: ["console"],
  },
  "pricing.residents.proof": {
    type: "json",
    default: [...DEFAULT_RESIDENT_PRICING.proof],
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    validate: residentProofError,
    i18n: {
      label: "setting.pricing.residents.proof",
      description: "setting.pricing.residents.proof.description",
    },
    keywords: ["resident", "proof", "id", "document"],
    page: "payments",
    group: "residents",
    order: 3,
    surfaces: ["console"],
  },
  "refunds.approvalThresholdMinor": {
    ...former(1, "refunds"),
    type: "integer",
    default: DEFAULT_REFUND_APPROVAL_THRESHOLD_MINOR,
    i18n: label("refunds.approvalThresholdMinor"),
    keywords: ["refund", "approval", "threshold", "second approver"],
    ui: {
      customPage: "commerce-settings",
      min: 0,
      max: 10_000_000_000,
      unit: "setting.unit.minorUnits",
    },
  },
  "pricing.sibling.rule": {
    ...former(2, "sibling"),
    type: "json",
    default: { ...DEFAULT_SIBLING_RULE },
    validate: siblingRuleError,
    i18n: label("pricing.sibling.rule"),
    keywords: ["sibling", "brother", "sister", "discount"],
  },
  "memberships.freeze.policy": {
    ...former(3, "freeze"),
    type: "json",
    default: { ...DEFAULT_FREEZE_POLICY },
    validate: freezePolicyError,
    i18n: label("memberships.freeze.policy"),
    keywords: ["freeze", "pause", "membership", "notice"],
  },
  "payments.dunning.policy": {
    ...former(4, "dunning"),
    type: "json",
    default: {
      reminderDays: [...DEFAULT_DUNNING_POLICY.reminderDays],
      retryDays: [...DEFAULT_DUNNING_POLICY.retryDays],
      autopayNoticeDays: 3,
    },
    validate: dunningPolicyError,
    i18n: label("payments.dunning.policy"),
    keywords: ["dunning", "reminder", "retry", "overdue"],
  },
  "billing.prorateFirstPeriod": {
    ...former(5, "billing"),
    type: "boolean",
    default: true,
    i18n: label("billing.prorateFirstPeriod"),
    keywords: ["prorate", "first period", "partial month"],
  },
  "payments.instalments.max": {
    ...former(6, "billing"),
    type: "integer",
    default: 6,
    i18n: label("payments.instalments.max"),
    keywords: ["instalments", "installments", "plan", "split"],
    ui: { customPage: "commerce-settings", min: 2, max: 12 },
  },
  // 0 = a make-up credit never expires.
  "credits.makeUp.expiryDays": {
    ...former(7, "billing"),
    type: "integer",
    default: 90,
    i18n: label("credits.makeUp.expiryDays"),
    keywords: ["make-up", "credit", "expiry"],
    ui: { customPage: "commerce-settings", min: 0, max: 3650, unit: "setting.unit.days" },
  },
  "recommendations.plans.enabled": {
    ...former(8, "billing"),
    type: "boolean",
    default: false,
    i18n: label("recommendations.plans.enabled"),
    keywords: ["recommend", "cheaper plan", "pack", "attendance"],
  },
  // "" = reports use the academy currency.
  "reporting.currency": {
    ...former(9, "currency"),
    type: "string",
    default: "",
    validate: reportingCurrencyError,
    i18n: label("reporting.currency"),
    keywords: ["reporting", "currency", "convert", "FX"],
  },
  // Billing day 1 (item 10, owner decision D2): ONE renewal grace — the "Pay by" date in reminders
  // is the due date plus these days, and an unpaid membership is suspended on that day (it replaces
  // `payments.dunning.policy`'s suspendAfterDays). The child may attend meanwhile.
  "commerce.dunning.graceDays": {
    ...former(10, "dunning"),
    type: "integer",
    default: DEFAULT_GRACE_DAYS,
    i18n: label("commerce.dunning.graceDays"),
    keywords: ["grace", "renewal", "pay by", "suspend", "dunning", "overdue"],
    ui: { customPage: "commerce-settings", min: 0, max: 60, unit: "setting.unit.days" },
  },
  // V21 (venue hire, owner YES 19 Nov): how long a guest pay link, sent to an outside hirer with no account, stays
  // valid. A policy choice, so a setting with a default, never a constant; the academy may shorten or lengthen it.
  "commerce.guestPayLinkDays": {
    ...former(40, "hire"),
    type: "integer",
    default: 14,
    i18n: label("commerce.guestPayLinkDays"),
    keywords: ["guest", "pay link", "hire", "hirer", "link", "expire"],
    ui: { min: 1, max: 90, unit: "setting.unit.days" },
  },
  // V21: how long the hirer's email, kept only for the receipt, stays after the guest invoice was written.
  "commerce.guestContactRetentionDays": {
    ...former(41, "hire"),
    type: "integer",
    default: 90,
    i18n: label("commerce.guestContactRetentionDays"),
    keywords: ["guest", "hirer", "email", "retention", "receipt", "privacy"],
    ui: { min: 1, max: 1095, unit: "setting.unit.days" },
  },
  // Billing day 1 (item 9): per business entity, whether families see prices with VAT included
  // (and the VAT part shown). An entity not listed follows its country: UAE and Saudi entities
  // include VAT (a ZATCA issuer's documents keep their own rules), others don't.
  "commerce.prices.vatIncluded": {
    ...former(11, "tax"),
    type: "json",
    default: {},
    validate: vatIncludedError,
    i18n: label("commerce.prices.vatIncluded"),
    keywords: ["VAT", "tax", "inclusive", "price", "entity", "family"],
  },
  // Billing day 1 (item 6): free trial sessions a child may have, once, per programme (the most
  // specific programme path wins, else the default; 0 = no trial).
  "trial.sessions": {
    ...former(12, "billing"),
    type: "json",
    default: { default: 0, programmes: {} },
    validate: trialSessionsError,
    i18n: label("trial.sessions"),
    keywords: ["trial", "free", "taster", "first session"],
  },
  // Move 10 (Markets), piece A: where card payments (Stripe Connect) are offered. The code's list
  // (`CONNECT_COUNTRIES`, the UAE) is the seed and the fallback; the owner re-checks Stripe's list
  // before an operator adds a country. Never empty, only countries we sell in.
  "markets.connect.countries": {
    type: "string[]",
    default: [...CONNECT_COUNTRIES],
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: connectCountriesProblem,
    sensitivity: "public",
    i18n: {
      label: "setting.markets.connect.countries",
      description: "setting.markets.connect.countries.description",
    },
    keywords: ["markets", "card payments", "stripe", "connect", "countries"],
    page: "platform",
    group: "markets",
    order: 1,
    ui: {
      options: CONNECT_COUNTRY_CATALOGUE.map((id) => ({
        id,
        i18n: `setting.option.country.${id}`,
      })),
    },
    surfaces: ["console"],
  },
  // ACA-1411 (product boundaries PBND-5): the processor behind the PaymentProvider seam. Stripe in
  // every environment; Figentra Pay is refused until the four conditions the owner accepted on
  // 17 Nov are met (`FIGENTRA_PAY_READINESS`, payment-processor.ts: the owner's to flip). Operators
  // only: the settings write asks for the platform_config capability, a second factor and a reason,
  // and keeps the change in the operator trail.
  [PAYMENT_PROCESSOR_KEY]: {
    type: "enum",
    default: DEFAULT_PAYMENT_PROCESSOR,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v: unknown) => paymentProcessorProblem(v),
    sensitivity: "public",
    i18n: {
      label: "setting.payments.processor",
      description: "setting.payments.processor.description",
    },
    keywords: ["payments", "processor", "card payments", "stripe", "figentra pay"],
    page: "platform",
    group: "markets",
    order: 2,
    ui: { options: opts("paymentProcessor", PAYMENT_PROCESSORS) },
    surfaces: ["console"],
  },
});
