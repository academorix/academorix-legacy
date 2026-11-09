import { defineSettings } from "@academorix/settings";

/*
 * studio's settings (spec 049 Definitions File — data only; the Settings Service's registry and
 * `pnpm settings:gen` import it).
 *
 *   studio.eventMaps.retentionMonths  how long tagged shot / event map events (performance data
 *                                     of a minor) are kept; the daily sweep in `retention.ts`
 *                                     hard-deletes older ones, voided rows included (row 12.24)
 */

export const DEFAULT_EVENT_MAP_RETENTION_MONTHS = 24;

export default defineSettings("studio", {
  "studio.eventMaps.retentionMonths": {
    type: "integer",
    default: DEFAULT_EVENT_MAP_RETENTION_MONTHS,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 3 && Number(v) <= 84 ? null : "Choose 3 to 84 months",
    sensitivity: "public",
    i18n: {
      label: "setting.studio.eventMaps.retentionMonths",
      description: "setting.studio.eventMaps.retentionMonths.description",
    },
    keywords: ["event map", "shot map", "retention", "privacy", "delete", "performance data"],
    page: "general",
    group: "coaching",
    order: 10,
    ui: { min: 3, max: 84, unit: "setting.unit.months" },
    surfaces: ["console"],
  },
});
