// Academorix file contract:
// Purpose: front_desk settings, part of the front_desk module.
// Boundary: what front_desk.settings declares and nothing the rest of the front_desk module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { defineSettings } from "@academorix/settings";

/*
 * Front-desk settings (spec 057 V.28) as spec 049 keys: data only (the Settings Service's
 * registry and `pnpm settings:gen` import it). Academy keys may be set per branch (node scope)
 * and locked by the academy.
 */

const EDIT = { tenant: "settings.tenant.edit", node: "settings.tenant.edit" } as const;

/** The desk actions a shared-desk device may offer (row 4.40, OD-7). */
export const SHARED_DESK_ACTIONS = [
  "checkIn",
  "pickupRelease",
  "payments",
  "visitors",
  "incidents",
] as const;

/** What the desk shows when it can't verify a pickup offline (OD-5); the academy may reword it. */
export const DEFAULT_PICKUP_OFFLINE_FALLBACK =
  "Pickup can't be checked without a connection. Do not release the child. Ask the collector to wait, confirm them with the coach and the child's guardian by phone, and follow the academy's pickup policy.";

/** The registered device list: `id` is the app's random install id, `name` the device's name. */
export function validateDeskDevices(v: unknown): string | null {
  if (!Array.isArray(v)) return "must be a list of devices";
  if (v.length > 100) return "has too many devices";
  const ids = new Set<string>();
  for (const d of v) {
    if (typeof d !== "object" || d === null) return "each device must be an object";
    const { id, name, sharedDesk } = d as Record<string, unknown>;
    if (typeof id !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(id)) return "a device id is invalid";
    if (typeof name !== "string" || name.length > 80) return "a device name is invalid";
    if (typeof sharedDesk !== "boolean") return "sharedDesk must be true or false";
    if (ids.has(id)) return "a device is listed twice";
    ids.add(id);
  }
  return null;
}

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
  // Late-pickup alert (spec 057 V.45): minutes after a session ended before the coach and the
  // pickup lead hear that children are still waiting (care/safety late-pickup.ts). 0 = off.
  "frontDesk.pickup.lateAlertMinutes": {
    type: "integer",
    default: 15,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 120 ? null : "Choose 0 to 120",
    sensitivity: "public",
    i18n: {
      label: "setting.frontDesk.pickup.lateAlertMinutes",
      description: "setting.frontDesk.pickup.lateAlertMinutes.description",
    },
    keywords: ["pickup", "late", "collection", "safeguarding", "waiting"],
    page: "frontDesk",
    group: "pickup",
    order: 1,
    ui: { min: 0, max: 120, unit: "setting.unit.minutes" },
    surfaces: ["console"],
  },
  // Owner decision OD-5 (spec 054, 2026-10-18): pickup is never verified or queued offline. The
  // desk shows this written instruction instead, until the connection is back.
  "frontDesk.pickup.offlineFallback": {
    type: "string",
    default: DEFAULT_PICKUP_OFFLINE_FALLBACK,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      typeof v === "string" && v.trim().length > 0 && v.length <= 500
        ? null
        : "Write 1 to 500 characters",
    sensitivity: "public",
    i18n: {
      label: "setting.frontDesk.pickup.offlineFallback",
      description: "setting.frontDesk.pickup.offlineFallback.description",
    },
    keywords: ["pickup", "offline", "collection", "fallback", "instruction"],
    page: "frontDesk",
    group: "pickup",
    order: 2,
    ui: { control: "textarea" },
    surfaces: ["console", "mobile"],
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
  // Shared-desk mode (row 4.40, owner decision OD-7 of 2026-10-18): every value is the
  // academy's; the defaults are the decision. The mobile app applies them on a device the
  // academy has registered as a shared desk.
  "frontDesk.sharedDesk.devices": {
    type: "json",
    default: [],
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: validateDeskDevices,
    sensitivity: "public",
    i18n: {
      label: "setting.frontDesk.sharedDesk.devices",
      description: "setting.frontDesk.sharedDesk.devices.description",
    },
    keywords: ["shared desk", "device", "tablet", "reception"],
    page: "frontDesk",
    group: "sharedDesk",
    order: 1,
    surfaces: ["console", "mobile"],
  },
  "frontDesk.sharedDesk.idleRelockMinutes": {
    type: "integer",
    default: 2,
    scopes: ["tenant", "node"],
    permission: EDIT,
    lockable: true,
    sensitivity: "public",
    i18n: {
      label: "setting.frontDesk.sharedDesk.idleRelockMinutes",
      description: "setting.frontDesk.sharedDesk.idleRelockMinutes.description",
    },
    keywords: ["shared desk", "lock", "idle", "timeout"],
    page: "frontDesk",
    group: "sharedDesk",
    order: 2,
    ui: { min: 1, max: 60, unit: "setting.unit.minutes" },
    surfaces: ["console", "mobile"],
  },
  "frontDesk.sharedDesk.unlock": {
    type: "enum",
    default: "biometricOrPasscode",
    scopes: ["tenant", "node"],
    permission: EDIT,
    lockable: true,
    sensitivity: "public",
    i18n: {
      label: "setting.frontDesk.sharedDesk.unlock",
      description: "setting.frontDesk.sharedDesk.unlock.description",
    },
    keywords: ["shared desk", "unlock", "face id", "passcode"],
    page: "frontDesk",
    group: "sharedDesk",
    order: 3,
    ui: {
      options: [
        { id: "biometricOrPasscode", i18n: "setting.option.sharedDeskUnlock.biometricOrPasscode" },
        { id: "biometricOnly", i18n: "setting.option.sharedDeskUnlock.biometricOnly" },
      ],
    },
    surfaces: ["console", "mobile"],
  },
  "frontDesk.sharedDesk.privacyCover": {
    type: "boolean",
    default: true,
    scopes: ["tenant", "node"],
    permission: EDIT,
    lockable: true,
    sensitivity: "public",
    i18n: {
      label: "setting.frontDesk.sharedDesk.privacyCover",
      description: "setting.frontDesk.sharedDesk.privacyCover.description",
    },
    keywords: ["shared desk", "privacy", "names", "photos"],
    page: "frontDesk",
    group: "sharedDesk",
    order: 4,
    surfaces: ["console", "mobile"],
  },
  // "" = no automatic end-of-shift sign-out; otherwise the device's local HH:MM.
  "frontDesk.sharedDesk.shiftEndSignOut": {
    type: "string",
    default: "",
    scopes: ["tenant", "node"],
    permission: EDIT,
    lockable: true,
    validate: (v) =>
      v === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? null : "must be HH:MM or empty",
    sensitivity: "public",
    i18n: {
      label: "setting.frontDesk.sharedDesk.shiftEndSignOut",
      description: "setting.frontDesk.sharedDesk.shiftEndSignOut.description",
    },
    keywords: ["shared desk", "shift", "sign out", "end of day"],
    page: "frontDesk",
    group: "sharedDesk",
    order: 5,
    surfaces: ["console", "mobile"],
  },
  "frontDesk.sharedDesk.allowedActions": {
    type: "string[]",
    default: [...SHARED_DESK_ACTIONS],
    scopes: ["tenant", "node"],
    permission: EDIT,
    lockable: true,
    sensitivity: "public",
    i18n: {
      label: "setting.frontDesk.sharedDesk.allowedActions",
      description: "setting.frontDesk.sharedDesk.allowedActions.description",
    },
    keywords: ["shared desk", "actions", "allow"],
    page: "frontDesk",
    group: "sharedDesk",
    order: 6,
    ui: {
      options: SHARED_DESK_ACTIONS.map((id) => ({
        id,
        i18n: `setting.option.sharedDeskAction.${id}`,
      })),
    },
    surfaces: ["console", "mobile"],
  },
  "frontDesk.sharedDesk.guidedAccess": {
    type: "boolean",
    default: false,
    scopes: ["tenant", "node"],
    permission: EDIT,
    lockable: true,
    sensitivity: "public",
    i18n: {
      label: "setting.frontDesk.sharedDesk.guidedAccess",
      description: "setting.frontDesk.sharedDesk.guidedAccess.description",
    },
    keywords: ["shared desk", "guided access", "kiosk", "pinning"],
    page: "frontDesk",
    group: "sharedDesk",
    order: 7,
    surfaces: ["console", "mobile"],
  },
});
