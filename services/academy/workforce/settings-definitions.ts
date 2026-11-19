import { defineSettings } from "@academorix/settings";

/*
 * Workforce settings as spec 049 keys: data only (the Settings Service's registry and
 * `pnpm settings:gen` import it). The academy sets them; the platform default applies until it
 * does. None of them is a security rule: the bounds are strict so a value can't switch a check
 * off (clock-in always checks the place, a swap always checks leave, availability and overlap).
 */

const EDIT = { tenant: "workforce.manage" } as const;

/** Whether `v` is a whole number from `min` to `max`. */
const wholeBetween = (v: unknown, min: number, max: number): boolean =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

export default defineSettings("workforce", {
  // On: a swap or cover offer waits for a manager after the taker accepts. Off: the accept
  // completes it (the same leave, availability and overlap checks still apply).
  "workforce.swaps.needApproval": {
    type: "boolean",
    default: true,
    scopes: ["platform", "tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.swaps.needApproval",
      description: "setting.workforce.swaps.needApproval.description",
    },
    keywords: ["shift", "swap", "cover", "approval", "rota", "workforce"],
    page: "workforce",
    group: "swaps",
    order: 1,
    surfaces: ["console"],
  },
  // Minutes after a shift starts before a clock-in is flagged "late".
  "workforce.clock.graceMinutes": {
    type: "integer",
    default: 15,
    scopes: ["platform", "tenant"],
    permission: EDIT,
    validate: (v) => (wholeBetween(v, 0, 120) ? null : "Choose 0 to 120"),
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.clock.graceMinutes",
      description: "setting.workforce.clock.graceMinutes.description",
    },
    keywords: ["clock", "late", "grace", "shift", "workforce"],
    page: "workforce",
    group: "clock",
    order: 1,
    ui: { min: 0, max: 120, unit: "setting.unit.minutes" },
    surfaces: ["console"],
  },
  // Minutes before a shift starts that a clock-in is still "on time" (earlier is flagged "early").
  "workforce.clock.earlyMinutes": {
    type: "integer",
    default: 30,
    scopes: ["platform", "tenant"],
    permission: EDIT,
    validate: (v) => (wholeBetween(v, 0, 240) ? null : "Choose 0 to 240"),
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.clock.earlyMinutes",
      description: "setting.workforce.clock.earlyMinutes.description",
    },
    keywords: ["clock", "early", "shift", "workforce"],
    page: "workforce",
    group: "clock",
    order: 2,
    ui: { min: 0, max: 240, unit: "setting.unit.minutes" },
    surfaces: ["console"],
  },
  // How close to the venue's pin a phone clock-in counts as "at the venue".
  "workforce.clock.placeRadiusMeters": {
    type: "integer",
    default: 150,
    scopes: ["platform", "tenant"],
    permission: EDIT,
    validate: (v) => (wholeBetween(v, 50, 1000) ? null : "Choose 50 to 1000"),
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.clock.placeRadiusMeters",
      description: "setting.workforce.clock.placeRadiusMeters.description",
    },
    keywords: ["clock", "place", "radius", "venue", "distance", "workforce"],
    page: "workforce",
    group: "clock",
    order: 3,
    ui: { min: 50, max: 1000, unit: "setting.unit.meters" },
    surfaces: ["console"],
  },
  // Whole days of notice a leave request needs before its first day (0 = none).
  "workforce.leave.noticeDays": {
    type: "integer",
    default: 0,
    scopes: ["platform", "tenant"],
    permission: EDIT,
    validate: (v) => (wholeBetween(v, 0, 60) ? null : "Choose 0 to 60"),
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.leave.noticeDays",
      description: "setting.workforce.leave.noticeDays.description",
    },
    keywords: ["leave", "notice", "holiday", "workforce"],
    page: "workforce",
    group: "leave",
    order: 1,
    ui: { min: 0, max: 60, unit: "setting.unit.days" },
    surfaces: ["console"],
  },
});
