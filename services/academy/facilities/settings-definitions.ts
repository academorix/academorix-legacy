import { defineSettings } from "@academorix/settings";

/*
 * Facilities' academy settings as `facilities.*` keys — spec 049's Definitions File (data and
 * pure validators only). The values live in the Settings Service; `./settings.ts` reads and
 * writes them.
 *
 * Both keys are `operatorOnly`: the one editor is facilities' own `PUT /facilities/settings`
 * (`facilities.manage`, its own validation and audit), which writes through the settings
 * service's system move; the generic `PUT /settings/values` stays closed to academy members.
 */

export const FACILITIES_DEFAULT_CURRENCY = "AED";

const OWNED = {
  scopes: ["tenant"],
  operatorOnly: true,
  permission: { tenant: "settings.tenant.edit" },
  sensitivity: "public",
  page: "facilities",
  group: "booking",
  surfaces: ["console"],
} as const;

export default defineSettings("facilities", {
  "facilities.publicBookingEnabled": {
    type: "boolean",
    default: false,
    ...OWNED,
    i18n: { label: "setting.facilities.publicBookingEnabled" },
    order: 1,
  },
  "facilities.currency": {
    type: "string",
    default: FACILITIES_DEFAULT_CURRENCY,
    ...OWNED,
    i18n: { label: "setting.facilities.currency" },
    order: 2,
    validate: (v) => (/^[A-Z]{3}$/.test(String(v)) ? null : "must be an ISO 4217 code"),
  },
});
