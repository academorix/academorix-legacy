import { FLAG_CATALOGUE, MODULE_KEYS, type ModuleKey } from "@academorix/api";
import { defineSettings, type SettingSpec, type WritableScope } from "@academorix/settings";

/*
 * config's settings (spec 049 Definitions File; spec 042's remote-config keys) — data only,
 * imported by the Settings Service and `pnpm settings:gen`: `modules.<key>` (operator overrides of
 * the module catalogue), `platform.status` and `platform.release.policy`.
 * 042's transitional override tables move here through settings' `importLegacyOverrides`.
 *
 * Every write is an operator write (042: `WriteOverrideRequest` carries the Operator Flag).
 */

/**
 * The scopes a module key may be set at: the scopes config takes an override at for its flag
 * (ACA-2583, CTO ruling 5, 28 Nov 2026). The platform always; an academy only where the flag is
 * tenant-overridable (a server-gated module); a member never (no module flag is user-overridable).
 * A module without a server gate refuses the academy scope here exactly as config refuses it.
 */
export function moduleScopes(key: ModuleKey): WritableScope[] {
  const def = FLAG_CATALOGUE[key];
  const scopes: WritableScope[] = ["platform"];
  if (def.tenantOverridable) scopes.push("tenant");
  if (def.userOverridable) scopes.push("user");
  return scopes;
}

const moduleKey = (key: ModuleKey): SettingSpec => ({
  type: "boolean",
  default: true,
  scopes: moduleScopes(key),
  permission: {},
  operatorOnly: true,
  sensitivity: "public",
  i18n: { label: `setting.modules.${key}` },
  keywords: ["module", "flag", key],
  page: "modules",
  group: "catalogue",
  surfaces: ["console"],
});

/** `ui.feedback.toastMs.<kind>`: an integer of milliseconds, platform scope, operator only. */
const toastKey = (
  kind: string,
  def: number,
  min: number,
  max: number,
  order: number,
): [string, SettingSpec] => [
  `ui.feedback.toastMs.${kind}`,
  {
    type: "integer",
    default: def,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= min && Number(v) <= max
        ? null
        : `Choose ${min} to ${max}`,
    sensitivity: "public",
    i18n: {
      label: `setting.ui.feedback.toastMs.${kind}`,
      description: `setting.ui.feedback.toastMs.${kind}.description`,
    },
    keywords: ["message", "toast", "notice", "time", kind],
    page: "platform",
    group: "feedback",
    order,
    ui: { min, max, unit: "setting.unit.milliseconds" },
    surfaces: ["console", "mobile"],
  },
];

const toastKeys = Object.fromEntries([
  toastKey("success", 4000, 2000, 10000, 1),
  toastKey("info", 4000, 2000, 10000, 2),
  toastKey("warning", 6000, 3000, 15000, 3),
  toastKey("withAction", 8000, 4000, 20000, 4),
]);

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
  // The typed reason every operator write carries (the operator trail). Platform scope only, no
  // academy override. The shortest reason can only be raised from 10 (a shorter one would weaken
  // the trail); the longest is 100 to 2000. `services/lib/operator-authority.ts` re-applies the
  // same bounds on read and falls back to 10 / 500, so an unreadable value never blocks a write.
  "ops.reason.minLength": {
    type: "integer",
    default: 10,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 10 && Number(v) <= 100 ? null : "Choose 10 to 100",
    sensitivity: "public",
    i18n: {
      label: "setting.ops.reason.minLength",
      description: "setting.ops.reason.minLength.description",
    },
    keywords: ["reason", "operator", "trail", "audit"],
    page: "platform",
    group: "operators",
    order: 1,
    surfaces: ["console"],
  },
  "ops.reason.maxLength": {
    type: "integer",
    default: 500,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 100 && Number(v) <= 2000 ? null : "Choose 100 to 2000",
    sensitivity: "public",
    i18n: {
      label: "setting.ops.reason.maxLength",
      description: "setting.ops.reason.maxLength.description",
    },
    keywords: ["reason", "operator", "trail", "audit"],
    page: "platform",
    group: "operators",
    order: 2,
    surfaces: ["console"],
  },
  // How long a message stays on screen, per kind (owner 18 Nov: a policy choice is a setting).
  // Platform scope only; the apps clamp to the same bounds on read and fall back to the default.
  // "Danger" and "loading" messages stay until closed and are not settings.
  ...toastKeys,
  // A member who needs more time: doubles every time on screen, never shortens (user scope).
  "accessibility.keepMessagesLonger": {
    type: "boolean",
    default: false,
    scopes: ["user"],
    permission: {},
    perTenantUser: false,
    sensitivity: "public",
    i18n: {
      label: "setting.accessibility.keepMessagesLonger",
      description: "setting.accessibility.keepMessagesLonger.description",
    },
    keywords: ["accessibility", "message", "toast", "time", "longer"],
    page: "general",
    group: "accessibility",
    order: 1,
    surfaces: ["console", "mobile"],
  },
  // Integration decision (launch batch G, row 2.8): a module that moved its settings into the
  // Settings Service deletes the academy's former row once it is copied. That delete is OFF
  // everywhere until the owner turns this on (`services/lib/legacy-settings.ts`): the values are
  // still copied and read from the Settings Service, the former row just stays where it was.
  "platform.legacySettings.delete.enabled": {
    type: "boolean",
    default: false,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: {
      label: "setting.platform.legacySettings.delete.enabled",
      description: "setting.platform.legacySettings.delete.enabled.description",
    },
    keywords: ["legacy", "settings", "move", "delete", "kill switch"],
    page: "platform",
    group: "retention",
    order: 1,
    surfaces: ["console"],
  },
  // ACA-1481: an athlete may wear the `club` kit colourway, drawn in the academy's theme primary
  // and accent. On by default; off draws every club kit as the home kit. The apps read it with the
  // theme they already load and never send it; the drawing also falls back below 3:1 contrast.
  "avatars.kitsInOurColours": {
    type: "boolean",
    default: true,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.avatars.kitsInOurColours",
      description: "setting.avatars.kitsInOurColours.description",
    },
    keywords: ["avatar", "kit", "colours", "club", "theme", "primary", "accent"],
    page: "general",
    group: "avatars",
    order: 4,
    surfaces: ["console", "mobile"],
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
