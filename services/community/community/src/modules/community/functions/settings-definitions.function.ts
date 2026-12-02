import { DEFAULT_QUICK_REACTIONS, quickReactionsError } from "@academorix/domain";
import { defineSettings, type SettingSpec } from "@academorix/settings";

/*
 * Academy community (spec 055) as spec 049 keys: data only (the Settings Service's registry and
 * `pnpm academorix gen settings` import it). Every default is the safe one: staff post, under-18s are held
 * and can't comment, the report threshold and the filter are on. Read at runtime through
 * `./settings-read.ts` and turned into `CommunitySettings` by `@academorix/domain`.
 */

/** The settings key of the academy's Buffer access token (a `secret`: write-only). */
export const EXTERNAL_TOKEN_KEY = "community.externalPublishing.buffer.token";

/**
 * The academy's three quick reactions in the Community (L3, ACA-1839; quick-reactions.ts): exactly
 * three different reactions from the picker's list. Written only by PUT /community/quick-reactions
 * (staff with `settings.tenant.edit` at the academy), which checks the `comms.quickReactions` flag
 * first; read only while that flag is on.
 */
export const QUICK_REACTIONS_KEY = "community.quickReactions";

const tenantSwitch = (
  key: string,
  def: boolean,
  order: number,
  keywords: readonly string[],
): SettingSpec => ({
  type: "boolean",
  default: def,
  scopes: ["tenant"],
  permission: { tenant: "settings.tenant.edit" },
  sensitivity: "public",
  i18n: { label: `setting.${key}`, description: `setting.${key}.description` },
  keywords,
  page: "privacy",
  group: "community",
  order,
  surfaces: ["console"],
});

export default defineSettings("community", {
  "community.posting.guardians": tenantSwitch("community.posting.guardians", false, 1, [
    "community",
    "post",
    "guardian",
    "parent",
  ]),
  "community.posting.athletes": tenantSwitch("community.posting.athletes", false, 2, [
    "community",
    "post",
    "athlete",
  ]),
  "community.minors.holdForApproval": tenantSwitch("community.minors.holdForApproval", true, 3, [
    "community",
    "child",
    "minor",
    "approval",
    "safeguarding",
  ]),
  "community.minors.comments": tenantSwitch("community.minors.comments", false, 4, [
    "community",
    "child",
    "minor",
    "comment",
  ]),
  "community.preModeration": tenantSwitch("community.preModeration", false, 5, [
    "community",
    "moderation",
    "approval",
  ]),
  "community.reportThreshold": {
    type: "integer",
    default: 3,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 20 ? null : "Choose 1 to 20",
    sensitivity: "public",
    i18n: {
      label: "setting.community.reportThreshold",
      description: "setting.community.reportThreshold.description",
    },
    keywords: ["community", "report", "moderation"],
    page: "privacy",
    group: "community",
    order: 6,
    ui: { min: 1, max: 20 },
    surfaces: ["console"],
  },
  "community.blockedWords": {
    type: "string",
    default: "",
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      typeof v === "string" && v.length <= 8000 ? null : "Keep the list under 8,000 characters",
    sensitivity: "public",
    i18n: {
      label: "setting.community.blockedWords",
      description: "setting.community.blockedWords.description",
    },
    keywords: ["community", "filter", "words", "profanity", "moderation"],
    page: "privacy",
    group: "community",
    order: 7,
    ui: { control: "textarea" },
    surfaces: ["console"],
  },
  "community.moderationContact": {
    type: "string",
    default: "",
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      typeof v === "string" && v.length <= 200 ? null : "Keep the contact under 200 characters",
    sensitivity: "public",
    i18n: {
      label: "setting.community.moderationContact",
      description: "setting.community.moderationContact.description",
    },
    keywords: ["community", "moderation", "contact", "report"],
    page: "privacy",
    group: "community",
    order: 8,
    ui: { control: "text" },
    surfaces: ["console"],
  },
  "community.keepLeaverPosts": tenantSwitch("community.keepLeaverPosts", false, 9, [
    "community",
    "leave",
    "posts",
  ]),
  "community.live.replayDays": {
    type: "integer",
    default: 7,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 30 ? null : "Choose 0 to 30",
    sensitivity: "public",
    i18n: {
      label: "setting.community.live.replayDays",
      description: "setting.community.live.replayDays.description",
    },
    keywords: ["community", "live", "stream", "replay", "video"],
    page: "privacy",
    group: "community",
    order: 10,
    ui: { min: 0, max: 30, unit: "setting.unit.days" },
    surfaces: ["console"],
  },
  // Sharing a post to the academy's own public social channels (decisions.md CD-22): off by
  // default; only an owner or admin sends one, and only with every tagged child's consent.
  "community.externalPublishing": tenantSwitch("community.externalPublishing", false, 11, [
    "community",
    "social",
    "buffer",
    "publish",
    "share",
    "instagram",
    "facebook",
  ]),
  [QUICK_REACTIONS_KEY]: {
    type: "string[]",
    default: [...DEFAULT_QUICK_REACTIONS.community],
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    writtenBy: "PUT /community/quick-reactions",
    validate: (v) => quickReactionsError(v),
    sensitivity: "public",
    i18n: {
      label: "setting.community.quickReactions",
      description: "setting.community.quickReactions.description",
    },
    keywords: ["community", "reaction", "emoji", "quick"],
    page: "privacy",
    group: "community",
    order: 13,
    // Its own screen waits for its board; the console offers the key only with the flag on.
    ui: { customPage: "quickReactions" },
    surfaces: ["console"],
  },
  // The academy's own Buffer access token: write-only (sealed under the academy data key), never
  // returned to a client, logged or audited. Read only by this service (`settings.readSecret`).
  [EXTERNAL_TOKEN_KEY]: {
    type: "string",
    default: null,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "secret",
    i18n: {
      label: "setting.community.externalPublishing.buffer.token",
      description: "setting.community.externalPublishing.buffer.token.description",
    },
    keywords: ["community", "social", "buffer", "token", "connect"],
    page: "privacy",
    group: "community",
    order: 12,
    surfaces: ["console"],
  },
});
