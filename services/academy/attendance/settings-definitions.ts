import { defineSettings } from "@academorix/settings";

/*
 * attendance's settings (spec 049 Definitions File — data only; the Settings Service's registry
 * and `pnpm settings:gen` import it). Read at runtime through `./settings-read.ts`.
 *
 *   attendance.absenceAlertAfter  unexcused absences in a row before the guardians and the
 *                                 coach are told (2.61); 2–10, default 2
 */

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
});
