import { defineSettings } from "@academorix/settings";

/*
 * Facility settings (spec 049 task 9, row 2.8) as Settings Service keys: data only (the
 * Settings Service's registry and `pnpm settings:gen` import it). They replace the former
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

/**
 * How long a new hire quote stays open when the manager gives no date (VN-4, CTO decision 26 Nov 2026: quotes expire, 7 days
 * by default). Never past the academy's ceiling (`facilities.hire.quoteValidMaxDays`): the shorter of the two wins.
 */
export const QUOTE_VALID_DEFAULT_DAYS = 7;

/**
 * The academy's longest single hire, hours (VN-4, CTO decision 26 Nov 2026): 24 until it sets another, at most 14 days. The
 * same numbers as the domain's `MAX_HIRE_HOURS` / `HIRE_HOURS_LIMIT` (a test holds them equal); kept here so this file stays
 * data only.
 */
export const HIRE_HOURS_DEFAULT = 24;
export const HIRE_HOURS_MIN = 1;
export const HIRE_HOURS_CEILING = 14 * 24;

/**
 * The building layer (V13, ACA-1226; CTO decision 26 Nov 2026): the systems a venue's provider can report on, in the order
 * real providers arrive (lights, gates, air conditioning, pool). The first release only reads their status; commands come
 * later, behind a confirmation and the audit.
 */
export type BuildingSystem = "lights" | "gates" | "ac" | "pool";
export const BUILDING_SYSTEMS: readonly BuildingSystem[] = ["lights", "gates", "ac", "pool"];

/**
 * The provider adapters the service knows (`building-providers.ts`). `fake` is the simulated provider: it invents
 * plausible readings and every answer from it says `simulated: true`. A real vendor joins this list with its adapter.
 */
export type BuildingProviderKey = "fake";
export const BUILDING_PROVIDER_KEYS: readonly BuildingProviderKey[] = ["fake"];

/** Venues one academy can map to providers (one entry per venue). */
export const BUILDING_VENUES_MAX = 500;
const VENUE_ID = /^res_[A-Za-z0-9_-]{1,80}$/;

/**
 * Checks `facilities.building.providers`: `{ "<res_ venue id>": { "<system>": "<provider key>" } }`. The vendor is chosen
 * per venue and per system; a system left out has no provider ("Not connected"). Pure: the settings service runs it.
 */
export function buildingProvidersError(v: unknown): string | null {
  if (v === null) return null;
  if (typeof v !== "object" || Array.isArray(v)) return "must be a map of venue to providers";
  const venues = Object.entries(v as Record<string, unknown>);
  if (venues.length > BUILDING_VENUES_MAX) return `at most ${BUILDING_VENUES_MAX} venues`;
  for (const [venueId, systems] of venues) {
    if (!VENUE_ID.test(venueId)) return "a key must be a venue id";
    if (typeof systems !== "object" || systems === null || Array.isArray(systems))
      return "each venue maps systems to providers";
    for (const [system, provider] of Object.entries(systems as Record<string, unknown>)) {
      if (!(BUILDING_SYSTEMS as readonly string[]).includes(system))
        return `unknown system ${system}`;
      if (!(BUILDING_PROVIDER_KEYS as readonly string[]).includes(String(provider)))
        return `unknown provider for ${system}`;
    }
  }
  return null;
}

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
  "facilities.hire.quoteValidDefaultDays": {
    type: "integer",
    default: QUOTE_VALID_DEFAULT_DAYS,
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
      label: "setting.facilities.hire.quoteValidDefaultDays",
      description: "setting.facilities.hire.quoteValidDefaultDays.description",
    },
    keywords: ["quote", "hire", "validity", "expiry", "default", "venue"],
    page: "facilities",
    group: "booking",
    order: 4,
    ui: { min: QUOTE_VALID_MIN_DAYS, max: QUOTE_VALID_LIMIT_DAYS, unit: "setting.unit.days" },
    surfaces: ["console"],
  },
  "facilities.hire.maxHireHours": {
    type: "integer",
    default: HIRE_HOURS_DEFAULT,
    scopes: ["tenant"],
    permission: MANAGE,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= HIRE_HOURS_MIN && Number(v) <= HIRE_HOURS_CEILING
        ? null
        : `Choose ${HIRE_HOURS_MIN} to ${HIRE_HOURS_CEILING} hours (14 days)`,
    sensitivity: "public",
    i18n: {
      label: "setting.facilities.hire.maxHireHours",
      description: "setting.facilities.hire.maxHireHours.description",
    },
    keywords: ["hire", "duration", "longest", "hours", "window", "venue"],
    page: "facilities",
    group: "booking",
    order: 5,
    ui: { min: HIRE_HOURS_MIN, max: HIRE_HOURS_CEILING, unit: "setting.unit.hours" },
    surfaces: ["console"],
  },
  // The building layer's provider per venue and system (V13, ACA-1226). Edited on the venue's Building panel
  // (`PUT /facilities/venues/:venueId/building/providers`), never on the generic settings page.
  "facilities.building.providers": {
    type: "json",
    default: {},
    scopes: ["tenant"],
    permission: MANAGE,
    validate: buildingProvidersError,
    sensitivity: "public",
    i18n: {
      label: "setting.facilities.building.providers",
      description: "setting.facilities.building.providers.description",
    },
    keywords: ["building", "lights", "gates", "air conditioning", "pool", "provider", "venue"],
    page: "facilities",
    group: "building",
    order: 10,
    ui: { customPage: "facilities" },
    surfaces: ["console"],
  },
});
