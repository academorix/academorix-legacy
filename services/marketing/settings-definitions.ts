import { DEFAULT_CONSENT_TEXT_VERSION, MARKETING_DEFAULTS } from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Marketing Settings (7.1) as `marketing.*` keys — spec 049's Definitions File: data and pure
 * validators only (the Settings Service's registry and `pnpm settings:gen` import it). The values
 * live in the Settings Service; `./settings.ts` reads and writes them.
 */

const EDIT = { tenant: "settings.tenant.edit" } as const;

export const DEFAULT_CONSENT_TEXT = {
  en: "I agree to receive news, offers and event invitations from the academy by the channels I choose. I can unsubscribe at any time.",
  ar: "أوافق على تلقي الأخبار والعروض ودعوات الفعاليات من الأكاديمية عبر القنوات التي أختارها، ويمكنني إلغاء الاشتراك في أي وقت.",
};

export default defineSettings("marketing", {
  "marketing.emailFromName": {
    type: "string",
    default: "",
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.emailFromName" },
    page: "marketing",
    group: "senders",
    surfaces: ["console"],
    validate: (v) => (String(v).length > 60 ? "Use at most 60 characters" : null),
  },
  "marketing.emailReplyTo": {
    type: "string",
    default: "", // "" = no reply-to (settings.ts answers null)
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.emailReplyTo" },
    page: "marketing",
    group: "senders",
    surfaces: ["console"],
    validate: (v) =>
      v === null || v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v))
        ? null
        : "Enter an email address",
  },
  "marketing.consentText": {
    type: "json",
    default: DEFAULT_CONSENT_TEXT,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.consentText" },
    page: "marketing",
    group: "consent",
    surfaces: ["console"],
  },
  "marketing.consentTextVersion": {
    type: "string",
    default: DEFAULT_CONSENT_TEXT_VERSION,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.consentTextVersion" },
    page: "marketing",
    group: "consent",
    surfaces: ["console"],
  },
  "marketing.quietHours": {
    type: "json",
    default: MARKETING_DEFAULTS.quietHours,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.quietHours" },
    page: "marketing",
    group: "delivery",
    surfaces: ["console"],
  },
  "marketing.frequencyCap": {
    type: "integer",
    default: MARKETING_DEFAULTS.frequencyCap,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.frequencyCap" },
    page: "marketing",
    group: "delivery",
    surfaces: ["console"],
    ui: { control: "number", min: 1, max: 7 },
  },
  "marketing.approvalThreshold": {
    type: "integer",
    default: MARKETING_DEFAULTS.approvalThreshold,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.approvalThreshold" },
    page: "marketing",
    group: "delivery",
    surfaces: ["console"],
    ui: { control: "number", min: 1, max: 100000 },
  },
  "marketing.timezone": {
    type: "string",
    default: MARKETING_DEFAULTS.timezone,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: { label: "marketing.settings.timezone" },
    page: "marketing",
    group: "delivery",
    surfaces: ["console"],
  },
});
