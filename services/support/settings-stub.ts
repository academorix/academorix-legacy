/*
 * INTEGRATION(049): the `support.*` settings. Spec 049 declares them in
 * `services/support/settings.ts` as `export default defineSettings("support", {...})` and resolves
 * them through `services/settings`; neither exists on main yet. This file carries the same
 * definitions as plain data (049's `SettingDefinition` shape, minus the factory) and a resolver
 * that answers each key's default, so the merge step replaces `supportSettings()` with 049's
 * `resolve()` and moves `SUPPORT_SETTING_DEFINITIONS` into `settings.ts` unchanged.
 *
 * INTEGRATION(042): `support.intercom.appId` reaches the console through 042's Member Config
 * (`support` section). Until then the console reads it from `GET /support/intercom/identity`.
 */

export const SUPPORT_SETTING_DEFINITIONS = {
  "support.chat.enabled": {
    type: "boolean",
    default: false, // off until the owner flips it on (design: tenant, default off)
    scopes: ["platform", "tenant"],
    sensitivity: "public",
    surfaces: ["console"],
    i18n: { label: "settings.support.chat.enabled.label" },
    page: "support",
    group: "chat",
  },
  "support.chat.mobile": {
    type: "boolean",
    default: false, // deferred: mobile Messenger only behind this flag + guardian consent (6.10)
    scopes: ["platform"],
    sensitivity: "public",
    surfaces: ["mobile"],
    i18n: { label: "settings.support.chat.mobile.label" },
    page: "support",
    group: "chat",
  },
  "support.intercom.appId": {
    type: "string",
    default: "", // set by an operator at platform scope; public (the Messenger's app id)
    scopes: ["platform"],
    sensitivity: "public",
    surfaces: ["console"],
    i18n: { label: "settings.support.intercom.appId.label" },
    page: "support",
    group: "chat",
  },
  "support.intercom.region": {
    type: "enum",
    default: "eu", // Open Question 1, assumed EU (owner decision 2026-10-04)
    scopes: ["platform"],
    sensitivity: "public",
    surfaces: ["console"],
    i18n: { label: "settings.support.intercom.region.label" },
    page: "support",
    group: "chat",
  },
  "support.helpCentre.url": {
    type: "string",
    default: "https://help.academorix.com", // Open Question 5: landing section
    scopes: ["platform"],
    sensitivity: "public",
    surfaces: ["console", "mobile"],
    i18n: { label: "settings.support.helpCentre.url.label" },
    page: "support",
    group: "help",
  },
  "support.mailbox": {
    type: "string",
    default: "support@academorix.com",
    scopes: ["platform"],
    sensitivity: "public",
    surfaces: [],
    i18n: { label: "settings.support.mailbox.label" },
    page: "support",
    group: "help",
  },
} as const;

export interface SupportSettings {
  chatEnabled: boolean;
  chatMobile: boolean;
  intercomAppId: string;
  intercomRegion: "us" | "eu" | "au";
  helpCentreUrl: string;
  mailbox: string;
}

/** INTEGRATION(049): replace with the resolved values for (platform, tenant). */
export async function supportSettings(_tenantId: string | null): Promise<SupportSettings> {
  const d = SUPPORT_SETTING_DEFINITIONS;
  return {
    chatEnabled: d["support.chat.enabled"].default,
    chatMobile: d["support.chat.mobile"].default,
    intercomAppId: d["support.intercom.appId"].default,
    intercomRegion: d["support.intercom.region"].default,
    helpCentreUrl: d["support.helpCentre.url"].default,
    mailbox: d["support.mailbox"].default,
  };
}
