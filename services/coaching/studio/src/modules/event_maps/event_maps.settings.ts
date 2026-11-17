// Academorix file contract:
// Purpose: Defines the studio.eventMaps.* setting keys (retention months, purge switch) as data for the Settings Service registry.
// Boundary: what event_maps.settings declares and nothing the rest of the event_maps module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { defineSettings } from "@academorix/settings";

/*
 * studio's settings (spec 049 Definitions File — data only; the Settings Service's registry and
 * `pnpm settings:gen` import it).
 *
 *   studio.eventMaps.retentionMonths  how long tagged shot / event map events (performance data
 *                                     of a minor) are kept; the daily sweep in `retention.ts`
 *                                     hard-deletes older ones, voided rows included (row 12.24)
 *   studio.eventMaps.purge.enabled    platform switch for that sweep; off by default
 */

export const DEFAULT_EVENT_MAP_RETENTION_MONTHS = 24;

export default defineSettings("studio", {
  // Integration decision (launch batch F): the nightly sweep hard-deletes a minor's performance
  // data, so it is OFF everywhere until the owner turns it on. While it is off `retention.ts`
  // deletes nothing; the academy's window above is still saved and shown.
  "studio.eventMaps.purge.enabled": {
    type: "boolean",
    default: false,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: {
      label: "setting.studio.eventMaps.purge.enabled",
      description: "setting.studio.eventMaps.purge.enabled.description",
    },
    keywords: ["event map", "shot map", "retention", "purge", "kill switch"],
    page: "platform",
    group: "retention",
    order: 2,
    surfaces: ["console"],
  },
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
