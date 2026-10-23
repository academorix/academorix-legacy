import { defineSettings } from "@academorix/settings";

/*
 * support's settings (spec 049 Definitions File — data and pure validators only, never an Encore
 * primitive; the Settings Service and `pnpm settings:gen` import it). Read at runtime through
 * `./settings-read.ts` (the Effective Values for the caller's academy).
 *
 *   support.chat.enabled     the academy turns the Intercom Messenger on for its staff (off by default)
 *   support.chat.mobile      operator flag for the mobile Messenger (guardian consent, spec 046 6.10)
 *   support.chat.consent     the guardian's own consent to the mobile Messenger (user scope; its
 *                            history is the consent record: who + when)
 *   support.intercom.appId   the Messenger's public app id (Intercom › Settings › Installation)
 *   support.intercom.region  the Intercom data region (owner decision 2026-10-04: EU)
 *   support.helpCentre.url   where help articles live
 *   support.mailbox          where support tickets are e-mailed
 */

const URL_RE = /^https:\/\/[^\s/$.?#].[^\s]*$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default defineSettings("support", {
  "support.chat.enabled": {
    type: "boolean",
    default: false,
    scopes: ["platform", "tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.support.chat.enabled",
      description: "setting.support.chat.enabled.description",
    },
    keywords: ["intercom", "chat", "messenger", "help"],
    page: "support",
    group: "chat",
    order: 1,
    surfaces: ["console"],
  },
  "support.chat.mobile": {
    type: "boolean",
    default: false,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: { label: "setting.support.chat.mobile" },
    keywords: ["intercom", "chat", "mobile"],
    page: "support",
    group: "chat",
    order: 2,
    surfaces: ["console"],
  },
  "support.chat.consent": {
    type: "boolean",
    default: false,
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.support.chat.consent",
      description: "setting.support.chat.consent.description",
    },
    keywords: ["intercom", "chat", "consent", "mobile"],
    page: "support",
    group: "chat",
    order: 5,
    surfaces: ["mobile"],
  },
  "support.intercom.appId": {
    type: "string",
    default: "",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      v === "" || /^[a-z0-9]{6,16}$/i.test(String(v)) ? null : "not an Intercom app id",
    sensitivity: "public",
    i18n: {
      label: "setting.support.intercom.appId",
      description: "setting.support.intercom.appId.description",
    },
    keywords: ["intercom", "app id"],
    page: "support",
    group: "chat",
    order: 3,
    surfaces: ["console"],
  },
  "support.intercom.region": {
    type: "enum",
    default: "eu",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: { label: "setting.support.intercom.region" },
    keywords: ["intercom", "region", "data residency"],
    page: "support",
    group: "chat",
    order: 4,
    ui: {
      options: [
        { id: "us", i18n: "setting.option.intercomRegion.us" },
        { id: "eu", i18n: "setting.option.intercomRegion.eu" },
        { id: "au", i18n: "setting.option.intercomRegion.au" },
      ],
    },
    surfaces: ["console"],
  },
  "support.helpCentre.url": {
    type: "string",
    default: "https://help.academorix.com",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) => (URL_RE.test(String(v)) ? null : "must be an https:// address"),
    sensitivity: "public",
    i18n: { label: "setting.support.helpCentre.url" },
    keywords: ["help", "articles", "help centre"],
    page: "support",
    group: "help",
    order: 1,
    surfaces: ["console", "mobile"],
  },
  "support.mailbox": {
    type: "string",
    default: "support@academorix.com",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) => (EMAIL_RE.test(String(v)) ? null : "must be an e-mail address"),
    sensitivity: "public",
    i18n: { label: "setting.support.mailbox" },
    keywords: ["support", "tickets", "email"],
    page: "support",
    group: "help",
    order: 2,
    surfaces: ["console"],
  },
});
