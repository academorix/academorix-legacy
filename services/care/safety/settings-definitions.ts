import {
  DEFAULT_AUTONOMY_POLICY,
  DEFAULT_PICKUP_POLICY,
  DEFAULT_RATIO_RULES,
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
});
