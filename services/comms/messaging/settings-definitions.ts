import { defineSettings } from "@academorix/settings";

/*
 * Minor messaging safety (spec 057 V.26) as spec 049 keys: data only (the Settings Service's
 * registry and `pnpm settings:gen` import it).
 *
 * `minor.messaging.guardianCopy` codifies the safeguarding rule already enforced in threads: a
 * guardian is copied on every staff ↔ under-18 thread. Platform scope only and it can never be
 * turned off — the key exists so the console can show the rule, not to change it.
 */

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
});
