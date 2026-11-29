import { defineSettings } from "@academorix/settings";

/*
 * Facility settings (spec 049 task 9, row 2.8) as Settings Service keys: data only (the
 * Settings Service's registry and `pnpm academorix gen settings` import it). They replace the former
 * `facility_settings` row; facilities reads them with `settings.tenantValuesInternal` and the
 * Facilities page saves them through `PUT /facilities/settings` (./settings.ts).
 */

/**
 * The prefix facilities reads its keys with (`settings.tenantValuesInternal`): the module prefix, one segment. The settings
 * service refuses a longer one such as `facilities.hire.` (ACA-1501 r2: that refusal failed every hire quote), so a read
 * takes the whole module and picks its key from the entries.
 */
export const FACILITIES_SETTINGS_PREFIX = "facilities.";

/** The billing currency until an academy sets its own. */
export const DEFAULT_CURRENCY = "AED";

const MANAGE = { tenant: "facilities.manage" } as const;

/**
 * How long a hire quote may stay open, in days from the day it is made or replaced (LV15, ACA-1501): the academy's own
 * ceiling, 90 until it sets another. Never past `QUOTE_VALID_LIMIT_DAYS`, the platform's hard cap: a quote holds its prices
 * for as long as it is open, so the cap bounds how long an old price can be accepted.
 */
export const QUOTE_VALID_MAX_DAYS = 90;
export const QUOTE_VALID_MIN_DAYS = 1;
export const QUOTE_VALID_LIMIT_DAYS = 180;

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
  "facilities.hire.quoteValidMaxDays": {
    type: "integer",
    default: QUOTE_VALID_MAX_DAYS,
    scopes: ["tenant"],
    permission: MANAGE,
    validate: (v) =>
      Number.isInteger(v) &&
      Number(v) >= QUOTE_VALID_MIN_DAYS &&
      Number(v) <= QUOTE_VALID_LIMIT_DAYS
        ? null
        : `Choose ${QUOTE_VALID_MIN_DAYS} to ${QUOTE_VALID_LIMIT_DAYS} days`,
    sensitivity: "public",
    i18n: {
      label: "setting.facilities.hire.quoteValidMaxDays",
      description: "setting.facilities.hire.quoteValidMaxDays.description",
    },
    keywords: ["quote", "hire", "validity", "expiry", "venue"],
    page: "facilities",
    group: "booking",
    order: 3,
    ui: { min: QUOTE_VALID_MIN_DAYS, max: QUOTE_VALID_LIMIT_DAYS, unit: "setting.unit.days" },
    surfaces: ["console"],
  },
});
