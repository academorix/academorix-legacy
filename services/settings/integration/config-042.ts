import { MODULE_KEYS } from "@academorix/api";
import { defineSettings, type SettingSpec } from "@academorix/settings";

/*
 * INTEGRATION(042): the remote-config keys 042's design moves into this framework —
 * `modules.<key>` (platform / tenant / user overrides of the module catalogue),
 * `platform.status` and `platform.release.policy`. 042 declares them in
 * `services/config/settings.ts`; until that file exists on main they live here, under the
 * names 042's design uses, so the first "move" (042's transitional override tables) has
 * somewhere to land. Merge step: delete this file, import `../config/settings` in
 * `../definitions.ts`.
 *
 * Every write is an operator write (042: `WriteOverrideRequest` carries the Operator Flag).
 */

const moduleKey = (key: string): SettingSpec => ({
  type: "boolean",
  default: true,
  scopes: ["platform", "tenant", "user"],
  permission: {},
  operatorOnly: true,
  sensitivity: "public",
  i18n: { label: `setting.modules.${key}` },
  keywords: ["module", "flag", key],
  page: "modules",
  group: "catalogue",
  surfaces: ["console"],
});

export default defineSettings("config", {
  ...Object.fromEntries(MODULE_KEYS.map((k) => [`modules.${k}`, moduleKey(k)])),
  "platform.status": {
    type: "enum",
    default: "operational",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: { label: "setting.platform.status" },
    page: "platform",
    group: "status",
    order: 1,
    ui: {
      options: [
        { id: "operational", i18n: "setting.option.platformStatus.operational" },
        { id: "maintenance", i18n: "setting.option.platformStatus.maintenance" },
      ],
    },
    surfaces: ["console"],
  },
  "platform.status.message": {
    type: "string",
    default: "",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: { label: "setting.platform.status.message" },
    page: "platform",
    group: "status",
    order: 2,
    ui: { control: "textarea" },
    surfaces: ["console"],
  },
  "platform.release.policy": {
    type: "json",
    default: {
      ios: { minimumVersion: "0.0.0", forceUpdateBelow: "0.0.0" },
      android: { minimumVersion: "0.0.0", forceUpdateBelow: "0.0.0" },
      web: { minimumVersion: "0.0.0", forceUpdateBelow: "0.0.0" },
    },
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: { label: "setting.platform.release.policy" },
    page: "platform",
    group: "release",
    ui: { customPage: "release-policy" },
    surfaces: ["console"],
  },
});
