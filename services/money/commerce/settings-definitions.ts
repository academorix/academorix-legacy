import {
  BOOKING_POLICY_LIMITS as LIMITS,
  DEFAULT_BOOKING_POLICY as POLICY,
  DEFAULT_RESIDENT_PRICING,
  residentDiscountsError,
  residentProofError,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Payment preferences (spec 057 V.25) as spec 049 keys: data only (the Settings Service's registry
 * and `pnpm settings:gen` import it). The academy decides whether autopay is offered at all; a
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

export default defineSettings("commerce", {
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
    default: true,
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
});
