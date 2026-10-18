import { defineSettings } from "@academorix/settings";

/*
 * Front-desk settings (spec 057 V.28) as spec 049 keys: data only (the Settings Service's
 * registry and `pnpm settings:gen` import it). Academy keys may be set per branch (node scope)
 * and locked by the academy.
 */

const EDIT = { tenant: "settings.tenant.edit", node: "settings.tenant.edit" } as const;

export default defineSettings("frontdesk", {
  // "" = the first branch the member is granted.
  "frontDesk.defaultBranch": {
    type: "string",
    default: "",
    scopes: ["user"],
    permission: {},
    perTenantUser: true,
    validate: (v) => (String(v).length > 64 ? "Choose a branch" : null),
    sensitivity: "public",
    i18n: {
      label: "setting.frontDesk.defaultBranch",
      description: "setting.frontDesk.defaultBranch.description",
    },
    keywords: ["branch", "reception", "front desk"],
    page: "frontDesk",
    group: "desk",
    order: 1,
    ui: { customPage: "frontDesk" },
    surfaces: ["console", "mobile"],
  },
  "frontDesk.scanner.feedback": {
    type: "enum",
    default: "soundHaptic",
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.frontDesk.scanner.feedback",
      description: "setting.frontDesk.scanner.feedback.description",
    },
    keywords: ["scanner", "sound", "vibration", "check-in"],
    page: "frontDesk",
    group: "desk",
    order: 2,
    ui: {
      options: [
        { id: "soundHaptic", i18n: "setting.option.scannerFeedback.soundHaptic" },
        { id: "sound", i18n: "setting.option.scannerFeedback.sound" },
        { id: "haptic", i18n: "setting.option.scannerFeedback.haptic" },
        { id: "off", i18n: "setting.option.scannerFeedback.off" },
      ],
    },
    surfaces: ["mobile"],
  },
  "frontDesk.kiosk.autoSignOutMinutes": {
    type: "integer",
    default: 15,
    scopes: ["tenant", "node"],
    permission: EDIT,
    lockable: true,
    sensitivity: "public",
    i18n: {
      label: "setting.frontDesk.kiosk.autoSignOutMinutes",
      description: "setting.frontDesk.kiosk.autoSignOutMinutes.description",
    },
    keywords: ["kiosk", "sign out", "timeout"],
    page: "frontDesk",
    group: "kiosk",
    order: 1,
    ui: { min: 1, max: 240, unit: "setting.unit.minutes" },
    surfaces: ["console"],
  },
  // Owner decision 2026-10-18 (OD-6): the till's four-eyes threshold is an academy policy.
  "frontDesk.till.varianceReviewMinor": {
    type: "integer",
    default: 1_000,
    scopes: ["tenant", "node"],
    permission: EDIT,
    lockable: true,
    validate: (v) =>
      Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 10_000_000
        ? null
        : "Enter a whole amount in minor units",
    sensitivity: "public",
    i18n: {
      label: "setting.frontDesk.till.varianceReviewMinor",
      description: "setting.frontDesk.till.varianceReviewMinor.description",
    },
    keywords: ["till", "cash", "variance", "drawer", "four eyes"],
    page: "frontDesk",
    group: "till",
    order: 1,
    ui: { min: 0, max: 10_000_000, unit: "setting.unit.minorUnits" },
    surfaces: ["console"],
  },
  "reception.checkin.requireCode": {
    type: "boolean",
    default: false,
    scopes: ["tenant", "node"],
    permission: EDIT,
    lockable: true,
    sensitivity: "public",
    i18n: {
      label: "setting.reception.checkin.requireCode",
      description: "setting.reception.checkin.requireCode.description",
    },
    keywords: ["check-in", "code", "reception"],
    page: "frontDesk",
    group: "kiosk",
    order: 2,
    surfaces: ["console"],
  },
});
