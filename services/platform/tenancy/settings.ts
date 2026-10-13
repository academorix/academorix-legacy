import { defineSettings } from "@academorix/settings";

/*
 * tenancy's settings (spec 049 Definitions File — data only, never an Encore primitive; the
 * Settings Service and `pnpm settings:gen` import it).
 *
 * `units.system` (X.46, Settings → General → Units): how measured distances and speeds read
 * across the console (wearable sessions, team load). Values are stored in SI units everywhere;
 * this key only changes how they are shown, for everyone in the academy.
 */

export default defineSettings("tenancy", {
  "units.system": {
    type: "enum",
    default: "metric",
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: { label: "setting.units.system", description: "setting.units.system.description" },
    keywords: ["units", "metric", "imperial", "km", "miles"],
    page: "general",
    group: "units",
    order: 1,
    ui: {
      options: [
        { id: "metric", i18n: "setting.option.units.metric" },
        { id: "imperial", i18n: "setting.option.units.imperial" },
      ],
    },
    surfaces: ["console"],
  },
});
