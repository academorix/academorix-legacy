import { DEFAULT_QUICK_REACTIONS, quickReactionsError } from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Minor messaging safety (spec 057 V.26) as spec 049 keys: data only (the Settings Service's
 * registry and `pnpm academorix gen settings` import it).
 *
 * `minor.messaging.guardianCopy` codifies the safeguarding rule already enforced in threads: a
 * guardian is copied on every staff ↔ under-18 thread. Platform scope only and it can never be
 * turned off — the key exists so the console can show the rule, not to change it.
 *
 * `messaging.editWindowMinutes` (2.70): how long after sending the sender may edit a message
 * (0–1440, default 15; 0 turns editing off). The original and every revision are kept as
 * evidence either way. Read at runtime through `./settings-read.ts`.
 *
 * `messaging.pushPreviews` (2.70): whether a message's push / email / SMS carries the first 90
 * characters and the thread subject (default on). Off: the notification names the sender and
 * says "New message" only. An attachment's name is never included either way.
 *
 * `messaging.linkPreviews` (2.70): whether the server fetches a preview (title, description,
 * image) for an https link in a message (default off: the academy turns it on). The linked
 * site receives the URL only.
 *
 * `messaging.quickReactions` (L3, ACA-1839; quick-reactions.ts): the academy's three quick
 * reactions under a message, exactly three different reactions from the picker's list. Written
 * only by PUT /messages/quick-reactions (staff with `settings.tenant.edit` at the academy), which
 * checks the `comms.quickReactions` flag first; read only while that flag is on.
 */

export const QUICK_REACTIONS_KEY = "messaging.quickReactions";

export default defineSettings("messaging", {
  "minor.messaging.guardianCopy": {
    type: "boolean",
    default: true,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) => (v === true ? null : "Guardians are always copied on threads with a minor"),
    sensitivity: "public",
    i18n: {
      label: "setting.minor.messaging.guardianCopy",
      description: "setting.minor.messaging.guardianCopy.description",
    },
    keywords: ["guardian", "child", "message", "safeguarding"],
    page: "privacy",
    group: "minors",
    order: 2,
    surfaces: ["console"],
  },
  "minor.messaging.peers": {
    type: "boolean",
    default: false,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    // Families and athletes message staff only (planDirectThread); athlete ↔ athlete threads
    // don't exist, so "on" is refused rather than shown as working. Lift with that feature.
    validate: (v) => (v === false ? null : "Messages between athletes aren't available yet"),
    sensitivity: "public",
    i18n: {
      label: "setting.minor.messaging.peers",
      description: "setting.minor.messaging.peers.description",
    },
    keywords: ["child", "message", "athletes", "minor"],
    page: "privacy",
    group: "minors",
    order: 3,
    surfaces: ["console"],
  },
  "messaging.editWindowMinutes": {
    type: "integer",
    default: 15,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 1440 ? null : "Choose 0 to 1440",
    sensitivity: "public",
    i18n: {
      label: "setting.messaging.editWindowMinutes",
      description: "setting.messaging.editWindowMinutes.description",
    },
    keywords: ["message", "edit", "chat"],
    page: "general",
    group: "messaging",
    order: 1,
    ui: { min: 0, max: 1440, unit: "setting.unit.minutes" },
    surfaces: ["console"],
  },
  "messaging.pushPreviews": {
    type: "boolean",
    default: true,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.messaging.pushPreviews",
      description: "setting.messaging.pushPreviews.description",
    },
    keywords: ["message", "push", "notification", "preview", "privacy"],
    page: "general",
    group: "messaging",
    order: 2,
    surfaces: ["console"],
  },
  "messaging.linkPreviews": {
    type: "boolean",
    // Off until the academy turns it on: the server fetches a third-party page (launch batch G).
    default: false,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.messaging.linkPreviews",
      description: "setting.messaging.linkPreviews.description",
    },
    keywords: ["message", "link", "preview", "url", "privacy"],
    page: "general",
    group: "messaging",
    order: 3,
    surfaces: ["console"],
  },
  [QUICK_REACTIONS_KEY]: {
    type: "string[]",
    default: [...DEFAULT_QUICK_REACTIONS.messaging],
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    writtenBy: "PUT /messages/quick-reactions",
    validate: (v) => quickReactionsError(v),
    sensitivity: "public",
    i18n: {
      label: "setting.messaging.quickReactions",
      description: "setting.messaging.quickReactions.description",
    },
    keywords: ["message", "chat", "reaction", "emoji", "quick"],
    page: "general",
    group: "messaging",
    order: 4,
    // Its own screen waits for its board; the console offers the key only with the flag on.
    ui: { customPage: "quickReactions" },
    surfaces: ["console"],
  },
});
