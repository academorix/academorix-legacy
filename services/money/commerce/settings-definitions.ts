import {
  DEFAULT_RESIDENT_PRICING,
  residentDiscountsError,
  residentProofError,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Payment preferences (spec 057 V.25) as spec 049 keys: data only (the Settings Service's registry
 * and `pnpm settings:gen` import it). The academy decides whether autopay is offered at all; a
 * guardian turns it on per academy. Enforcing `allowed` when a charge runs is commerce's job.
 */

const EDIT = { tenant: "settings.tenant.edit" } as const;

export default defineSettings("commerce", {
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
