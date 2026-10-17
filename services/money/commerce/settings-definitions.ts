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
});
