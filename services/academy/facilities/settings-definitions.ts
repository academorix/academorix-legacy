import { defineSettings } from "@academorix/settings";

/*
 * Facility settings (spec 049 task 9, row 2.8) as Settings Service keys: data only (the
 * Settings Service's registry and `pnpm settings:gen` import it). They replace the former
 * `facility_settings` row; facilities reads them with `settings.tenantValuesInternal` and the
 * Facilities page saves them through `PUT /facilities/settings` (./settings.ts).
 */

/** The billing currency until an academy sets its own. */
export const DEFAULT_CURRENCY = "AED";

const MANAGE = { tenant: "facilities.manage" } as const;

export default defineSettings("facilities", {
  "facilities.publicBooking.enabled": {
    type: "boolean",
    default: false,
    scopes: ["tenant"],
    permission: MANAGE,
    sensitivity: "public",
    i18n: {
      label: "setting.facilities.publicBooking.enabled",
      description: "setting.facilities.publicBooking.enabled.description",
    },
    keywords: ["booking", "hire", "venue", "app"],
    page: "facilities",
    group: "booking",
    order: 1,
    ui: { customPage: "facilities" },
    surfaces: ["console"],
  },
  "facilities.currency": {
    type: "string",
    default: DEFAULT_CURRENCY,
    scopes: ["tenant"],
    permission: MANAGE,
    validate: (v) => (/^[A-Z]{3}$/.test(String(v)) ? null : "currency must be a 3-letter code"),
    sensitivity: "public",
    i18n: {
      label: "setting.facilities.currency",
      description: "setting.facilities.currency.description",
    },
    keywords: ["currency", "price", "hire"],
    page: "facilities",
    group: "booking",
    order: 2,
    ui: { customPage: "facilities" },
    surfaces: ["console"],
  },
});
