import { defineSettings } from "@academorix/settings";

/*
 * Private-session policy (blueprint §13.4, row 2.51) as spec 049 keys: data only (the Settings
 * Service's registry and `pnpm settings:gen` import it). Scheduling reads the academy's values
 * when a payer cancels or a coach / desk marks a no-show (private-sessions.ts).
 */

const EDIT = { tenant: "settings.tenant.edit" } as const;

export default defineSettings("scheduling", {
  "privateSessions.cancelHoursBefore": {
    type: "integer",
    default: 24,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.privateSessions.cancelHoursBefore",
      description: "setting.privateSessions.cancelHoursBefore.description",
    },
    keywords: ["private session", "cancel", "cutoff", "late"],
    page: "privateSessions",
    group: "policy",
    order: 1,
    ui: { min: 0, max: 168, unit: "setting.unit.hours" },
    surfaces: ["console"],
  },
  "privateSessions.noShowFee": {
    type: "enum",
    default: "full",
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.privateSessions.noShowFee",
      description: "setting.privateSessions.noShowFee.description",
    },
    keywords: ["private session", "no-show", "fee", "charge"],
    page: "privateSessions",
    group: "policy",
    order: 2,
    ui: {
      options: [
        { id: "full", i18n: "setting.option.noShowFee.full" },
        { id: "none", i18n: "setting.option.noShowFee.none" },
      ],
    },
    surfaces: ["console"],
  },
});
