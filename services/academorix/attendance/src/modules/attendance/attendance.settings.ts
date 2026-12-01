// Academorix file contract:
// Purpose: attendance settings, part of the attendance module.
// Boundary: what attendance.settings declares and nothing the rest of the attendance module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { defineSettings } from "@academorix/settings";

/*
 * attendance's settings (spec 049 Definitions File — data only; the Settings Service's registry
 * and `pnpm academorix gen settings` import it). Read at runtime through `./settings-read.ts`.
 *
 *   attendance.absenceAlertAfter  unexcused absences in a row before the guardians and the
 *                                 coach are told (2.61); 2–10, default 2
 *   attendance.defaultStatus      how a new register is prefilled (spec 057 V.27)
 *   attendance.lateAfterMinutes   a check-in this long after the start marks late
 *   attendance.closeAfterHours    hours after the start the register stays open
 *   attendance.offline            the coach's app keeps marks offline and syncs later
 */

/** How long after an import it can still be undone, until an academy chooses otherwise (row MS-1e); never more than the ceiling. */
export const DEFAULT_IMPORT_UNDO_DAYS = 14;
export const MAX_IMPORT_UNDO_DAYS = 60;

const EDIT = { tenant: "settings.tenant.edit", node: "settings.tenant.edit" } as const;

export default defineSettings("attendance", {
  "attendance.absenceAlertAfter": {
    type: "integer",
    default: 2,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 2 && Number(v) <= 10 ? null : "Choose 2 to 10",
    sensitivity: "public",
    i18n: {
      label: "setting.attendance.absenceAlertAfter",
      description: "setting.attendance.absenceAlertAfter.description",
    },
    keywords: ["absence", "attendance", "alert", "missed"],
    page: "general",
    group: "attendance",
    order: 1,
    ui: { min: 2, max: 10, unit: "setting.unit.sessions" },
    surfaces: ["console"],
  },
  "attendance.defaultStatus": {
    type: "enum",
    default: "rsvp",
    scopes: ["tenant", "node"],
    permission: EDIT,
    lockable: true,
    sensitivity: "public",
    i18n: {
      label: "setting.attendance.defaultStatus",
      description: "setting.attendance.defaultStatus.description",
    },
    keywords: ["attendance", "register", "default", "prefill"],
    page: "general",
    group: "attendance",
    order: 2,
    ui: {
      options: [
        { id: "rsvp", i18n: "setting.option.attendanceDefault.rsvp" },
        { id: "present", i18n: "setting.option.attendanceDefault.present" },
        { id: "absent", i18n: "setting.option.attendanceDefault.absent" },
      ],
    },
    surfaces: ["console"],
  },
  "attendance.lateAfterMinutes": {
    type: "integer",
    default: 10,
    scopes: ["tenant", "node"],
    permission: EDIT,
    lockable: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 120 ? null : "Choose 0 to 120",
    sensitivity: "public",
    i18n: {
      label: "setting.attendance.lateAfterMinutes",
      description: "setting.attendance.lateAfterMinutes.description",
    },
    keywords: ["late", "attendance", "check-in", "minutes"],
    page: "general",
    group: "attendance",
    order: 3,
    ui: { min: 0, max: 120, unit: "setting.unit.minutes" },
    surfaces: ["console"],
  },
  "attendance.closeAfterHours": {
    type: "integer",
    default: 24,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    lockable: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 720 ? null : "Choose 1 to 720",
    sensitivity: "public",
    i18n: {
      label: "setting.attendance.closeAfterHours",
      description: "setting.attendance.closeAfterHours.description",
    },
    keywords: ["attendance", "register", "close", "lock"],
    page: "general",
    group: "attendance",
    order: 4,
    ui: { min: 1, max: 720, unit: "setting.unit.hours" },
    surfaces: ["console"],
  },
  "attendance.offline": {
    type: "boolean",
    default: true,
    scopes: ["user"],
    permission: {},
    perTenantUser: true,
    sensitivity: "public",
    i18n: {
      label: "setting.attendance.offline",
      description: "setting.attendance.offline.description",
    },
    keywords: ["offline", "attendance", "sync", "no signal"],
    page: "general",
    group: "attendance",
    order: 5,
    surfaces: ["mobile"],
  },
  "attendance.importUndoDays": {
    type: "integer",
    default: DEFAULT_IMPORT_UNDO_DAYS,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= MAX_IMPORT_UNDO_DAYS
        ? null
        : `Choose 1 to ${MAX_IMPORT_UNDO_DAYS}`,
    sensitivity: "public",
    i18n: {
      label: "setting.attendance.importUndoDays",
      description: "setting.attendance.importUndoDays.description",
    },
    keywords: ["import", "undo", "history", "days"],
    page: "general",
    group: "attendance",
    order: 6,
    ui: { min: 1, max: MAX_IMPORT_UNDO_DAYS, unit: "setting.unit.days" },
    surfaces: ["console"],
  },
});
