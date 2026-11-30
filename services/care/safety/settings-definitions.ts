import {
  DEFAULT_AUTONOMY_POLICY,
  DEFAULT_PICKUP_POLICY,
  DEFAULT_RATIO_RULES,
  HIDEABLE_INCIDENT_KINDS,
  incidentKindsHiddenProblem,
  PHOTO_REASK_SETTING,
  validateAutonomyPolicy,
  validateRatioRules,
  type AutonomyPolicy,
  type RatioRule,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Safety policy (row 2.8) as `safety.*` keys: data and pure validators only (the Settings
 * Service's registry and `pnpm settings:gen` import it). They replace the former
 * `safety_settings` row; safety reads them with `settings.tenantValuesInternal` and the Safety
 * settings page saves them through `PUT /safety/settings/*` (./settings-read.ts), which checks
 * `safety.manage`, validates, and audits `policy.updated`.
 *
 * `operatorOnly` closes the generic `PUT /settings/values` path for academy members: a policy
 * is only ever written through safety's own endpoints. The validators still bound what an
 * operator may write there.
 */

const OWNED = { operatorOnly: true, permission: { tenant: "settings.tenant.edit" } } as const;

/*
 * `safety.emergency.firstChunkSize` (lead ruling EM-4, ACA-911): how many recipients the FIRST
 * chunk of a fresh emergency alert hands to notifications (./emergency-handoff.ts). That chunk's
 * confirmation makes the alert live for staff and runs the cancel step, so it reaches more people
 * at once; every later chunk is HANDOFF_CHUNK (25). A platform setting: no academy or member can
 * change it (a delivery safeguard is not tuned per academy). Kept between 10 and 200 so one chunk
 * stays far inside the 2-minute heartbeat of an attempt (about 5 seconds per 25 recipients).
 */
export const FIRST_CHUNK_DEFAULT = 50;
export const FIRST_CHUNK_MIN = 10;
export const FIRST_CHUNK_MAX = 200;
export const FIRST_CHUNK_KEY = "safety.emergency.firstChunkSize";

/** A stored value as the first chunk's size: the default for anything that is not a whole number. */
export function firstChunkFrom(v: unknown): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v <= 0) return FIRST_CHUNK_DEFAULT;
  return Math.min(FIRST_CHUNK_MAX, Math.max(FIRST_CHUNK_MIN, v));
}

/*
 * `incidents.hiddenKinds` (ACA-2708, carried from ACA-1938): the incident kinds an academy does not
 * use (behaviour, near miss), left out of the report form. Ops sets the platform default for every
 * academy without its own value; an academy sets its own. Injury, illness and other are the
 * safeguarding minimum and can never be switched off: the write is refused at every scope, and a
 * stored value naming one is ignored on every read. With the platform flag
 * `care.safeguardingTypeMinimum` on, the server refuses a new report of a switched-off kind
 * (./incident-kind-gate.ts); off, nothing is refused.
 */
export const HIDDEN_INCIDENT_KINDS_KEY = "incidents.hiddenKinds";

const asList = (v: unknown): unknown[] | null => (Array.isArray(v) ? v : null);

export default defineSettings("safety", {
  "safety.ratioRules": {
    type: "json",
    default: DEFAULT_RATIO_RULES as unknown as RatioRule[],
    scopes: ["tenant"],
    ...OWNED,
    sensitivity: "public",
    i18n: { label: "setting.safety.ratioRules" },
    page: "safety",
    group: "ratios",
    surfaces: ["console"],
    ui: { customPage: "safety" },
    validate: (v) => (asList(v) ? validateRatioRules(v as RatioRule[]) : "Rules must be a list"),
  },
  "safety.pickupPolicy": {
    type: "json",
    default: DEFAULT_PICKUP_POLICY,
    scopes: ["tenant"],
    ...OWNED,
    sensitivity: "public",
    i18n: { label: "setting.safety.pickupPolicy" },
    page: "safety",
    group: "pickup",
    surfaces: ["console"],
    ui: { customPage: "safety" },
    validate: (v) => {
      const ttl = (v as { codeTtlMinutes?: unknown } | null)?.codeTtlMinutes;
      return Number.isInteger(ttl) && (ttl as number) >= 15 && (ttl as number) <= 24 * 60
        ? null
        : "A code lives between 15 minutes and 24 hours";
    },
  },
  "safety.autonomy": {
    type: "json",
    default: [DEFAULT_AUTONOMY_POLICY],
    scopes: ["tenant"],
    ...OWNED,
    sensitivity: "public",
    i18n: { label: "setting.safety.autonomy" },
    page: "safety",
    group: "autonomy",
    surfaces: ["console"],
    ui: { customPage: "safety" },
    validate: (v) => {
      const list = asList(v);
      if (!list) return "Policies must be a list";
      for (const p of list) {
        const why = validateAutonomyPolicy(p as AutonomyPolicy);
        if (why) return why;
      }
      return null;
    },
  },
  "safety.region": {
    type: "string",
    default: "default",
    scopes: ["tenant"],
    ...OWNED,
    sensitivity: "public",
    i18n: { label: "setting.safety.region" },
    page: "safety",
    group: "autonomy",
    surfaces: ["console"],
    ui: { customPage: "safety" },
    validate: (v) =>
      /^(default|[A-Z]{2})$/.test(String(v)) ? null : "Use a two-letter region code or default",
  },
  // ACA-1883 (CTO decision on x-20, the protective option): a photo yes given before the photo
  // wording had a version is asked again with the current words at the next app open; it still
  // counts for 30 days, then counts as no until the guardian answers (consent-policy.ts). The
  // academy's own choice, default on; counsel may review the default later.
  [PHOTO_REASK_SETTING]: {
    type: "boolean",
    default: true,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.consent.photo.reaskUnversioned",
      description: "setting.consent.photo.reaskUnversioned.description",
    },
    keywords: ["consent", "photo", "wording", "version", "ask again"],
    page: "privacy",
    group: "consent",
    surfaces: ["console"],
  },
  [HIDDEN_INCIDENT_KINDS_KEY]: {
    type: "string[]",
    default: [],
    scopes: ["platform", "tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    validate: (v) => incidentKindsHiddenProblem(v),
    i18n: {
      label: "setting.incidents.hiddenKinds",
      description: "setting.incidents.hiddenKinds.description",
    },
    keywords: ["incident", "kinds", "types", "hide", "behaviour", "near miss", "safeguarding"],
    page: "privacy",
    group: "incidents",
    order: 1,
    ui: {
      options: HIDEABLE_INCIDENT_KINDS.map((k) => ({
        id: k,
        i18n: `setting.option.incidentKind.${k}`,
      })),
    },
    surfaces: ["console", "mobile"],
  },
  [FIRST_CHUNK_KEY]: {
    type: "integer",
    default: FIRST_CHUNK_DEFAULT,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= FIRST_CHUNK_MIN && Number(v) <= FIRST_CHUNK_MAX
        ? null
        : `Choose ${FIRST_CHUNK_MIN} to ${FIRST_CHUNK_MAX}`,
    i18n: {
      label: "setting.safety.emergency.firstChunkSize",
      description: "setting.safety.emergency.firstChunkSize.description",
    },
    keywords: ["emergency", "alert", "delivery", "chunk", "batch"],
    page: "platform",
    group: "delivery",
    ui: { min: FIRST_CHUNK_MIN, max: FIRST_CHUNK_MAX },
    surfaces: ["console"],
  },
});
