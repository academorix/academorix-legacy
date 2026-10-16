import { CONSOLE_ROLE_KEYS } from "@academorix/iam";
import {
  EMPTY_TABLE_LAYOUTS,
  EMPTY_TOURS,
  validateTableLayouts,
  validateToursValue,
} from "@academorix/domain";
import { checkAcademySecurityValues } from "@academorix/identity";
import { defineSettings } from "@academorix/settings";

/*
 * identity's settings (spec 049 Definitions File — data and pure validators only, never an
 * Encore primitive; the Settings Service and `pnpm settings:gen` import it).
 *
 * Security policy (spec 044 Req 5; 049 Req 3.3): the platform floor is the default and the
 * platform scope (operators); an academy may only make each key stricter. Identity reads the
 * Effective Values with `settings.tenantValues` (`security-settings.ts`).
 *
 * Appearance keys owned here: digits, the user's language, and spec 043's mode, colour preset
 * and text size (`appearance.mode`, `appearance.preset`, `appearance.textSize` — a member's own,
 * across devices; `appearance.ts` serves them on `GET|PATCH /identity/me/appearance` and in the
 * Member Config). The academy's mode lock is applied when the theme is computed, never stored.
 */

/*
 * Spec 043's vocabulary, repeated here as data: the Settings codegen runs in plain Node, which
 * cannot load @academorix/theming (its presets are JSON imports). `appearance.test.ts` pins
 * these lists and defaults to `MODE_PREFERENCES`, `TEXT_SIZES` and `DEFAULT_APPEARANCE`, and the
 * identity endpoint checks a preset against the vendored set before it writes.
 */
export const APPEARANCE_MODES = ["light", "dark", "system"] as const;
export const APPEARANCE_TEXT_SIZES = ["sm", "md", "lg", "xl"] as const;
export const APPEARANCE_DEFAULTS = { mode: "system", preset: "academy", textSize: "md" } as const;

const TENANT_EDIT = "settings.tenant.edit";

/** spec 044: names the PLATFORM bound a value crosses (the framework names the parent bound). */
const platformBound = (field: Parameters<typeof checkAcademySecurityValues>[0]) => {
  const v = checkAcademySecurityValues(field)[0];
  return v ? `must be ${v.bound}` : null;
};

/** The platform maximum session lifetime academies may shorten: 30 days (owner default). */
export const PLATFORM_MAX_SESSION_HOURS = 24 * 30;

export default defineSettings("identity", {
  "security.password.minLength": {
    type: "integer",
    default: 8,
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    validate: (v) => platformBound({ minLength: v as number }),
    sensitivity: "public",
    stricterOnly: { kind: "min" },
    i18n: {
      label: "setting.security.password.minLength",
      description: "setting.security.password.minLength.description",
    },
    keywords: ["password", "length"],
    page: "security",
    group: "password",
    order: 1,
    ui: { min: 8, max: 128 },
    surfaces: ["console"],
  },
  "security.password.breachCheck": {
    type: "boolean",
    default: true,
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    validate: (v) => platformBound({ breachCheck: v as boolean }),
    sensitivity: "public",
    stricterOnly: { kind: "true" },
    i18n: {
      label: "setting.security.password.breachCheck",
      description: "setting.security.password.breachCheck.description",
    },
    keywords: ["password", "breach", "hibp"],
    page: "security",
    group: "password",
    order: 2,
    surfaces: ["console"],
  },
  "security.factor.requireFor": {
    type: "string[]",
    default: [],
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    stricterOnly: { kind: "superset" },
    i18n: {
      label: "setting.security.factor.requireFor",
      description: "setting.security.factor.requireFor.description",
    },
    keywords: ["2fa", "passkey", "two-factor"],
    page: "security",
    group: "factor",
    order: 1,
    ui: {
      options: CONSOLE_ROLE_KEYS.map((r) => ({ id: r, i18n: `setting.option.role.${r}` })),
    },
    surfaces: ["console"],
  },
  "security.factor.graceDays": {
    type: "integer",
    default: 14,
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    stricterOnly: { kind: "max" },
    i18n: {
      label: "setting.security.factor.graceDays",
      description: "setting.security.factor.graceDays.description",
    },
    page: "security",
    group: "factor",
    order: 2,
    ui: { min: 0, max: 90, unit: "setting.unit.days" },
    surfaces: ["console"],
  },
  "security.session.maxAgeHours": {
    type: "integer",
    default: PLATFORM_MAX_SESSION_HOURS,
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    validate: (v) => platformBound({ sessionMaxAgeHours: v as number }),
    sensitivity: "public",
    stricterOnly: { kind: "max" },
    i18n: {
      label: "setting.security.session.maxAgeHours",
      description: "setting.security.session.maxAgeHours.description",
    },
    keywords: ["session", "sign out", "timeout"],
    page: "security",
    group: "session",
    ui: { min: 1, max: PLATFORM_MAX_SESSION_HOURS, unit: "setting.unit.hours" },
    surfaces: ["console"],
  },
  "appearance.mode": {
    type: "enum",
    default: APPEARANCE_DEFAULTS.mode,
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: { label: "setting.appearance.mode" },
    keywords: ["dark", "light", "theme"],
    page: "appearance",
    group: "theme",
    order: 1,
    ui: {
      customPage: "appearance-editor",
      options: APPEARANCE_MODES.map((id) => ({ id, i18n: `theming.mode.${id}` })),
    },
    surfaces: ["console", "mobile"],
  },
  "appearance.preset": {
    type: "string",
    default: APPEARANCE_DEFAULTS.preset,
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: { label: "setting.appearance.preset" },
    keywords: ["colour", "color", "theme", "accent"],
    page: "appearance",
    group: "theme",
    order: 2,
    ui: { customPage: "appearance-editor" },
    surfaces: ["console", "mobile"],
    // `academy` or a Colour Preset's Product Name (the endpoint checks the vendored set).
    validate: (v) => (/^[a-z]{2,24}$/.test(String(v)) ? null : "is not a colour preset"),
  },
  "appearance.textSize": {
    type: "enum",
    default: APPEARANCE_DEFAULTS.textSize,
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: { label: "setting.appearance.textSize" },
    keywords: ["font", "size", "larger", "text"],
    page: "appearance",
    group: "theme",
    order: 3,
    ui: {
      customPage: "appearance-editor",
      options: APPEARANCE_TEXT_SIZES.map((id) => ({ id, i18n: `theming.textSize.${id}` })),
    },
    surfaces: ["console", "mobile"],
  },
  "appearance.digits": {
    type: "enum",
    default: "latn",
    scopes: ["tenant", "user"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    lockable: true,
    i18n: {
      label: "setting.appearance.digits",
      description: "setting.appearance.digits.description",
    },
    keywords: ["numbers", "arabic"],
    page: "appearance",
    group: "language",
    order: 2,
    ui: {
      options: [
        { id: "latn", i18n: "common.digits.latn" },
        { id: "arab", i18n: "common.digits.arab" },
      ],
    },
    surfaces: ["console", "mobile"],
  },
  "appearance.locale": {
    type: "enum",
    default: "en",
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.appearance.locale",
      description: "setting.appearance.locale.description",
    },
    keywords: ["language", "arabic", "english", "russian"],
    page: "appearance",
    group: "language",
    order: 1,
    ui: {
      options: [
        { id: "en", i18n: "setting.option.locale.en" },
        { id: "ar", i18n: "setting.option.locale.ar" },
        { id: "ru", i18n: "setting.option.locale.ru" },
      ],
    },
    surfaces: ["console", "mobile"],
  },
  // A person's console preferences (spec 051 D4): their own, across devices.
  "appearance.density": {
    type: "enum",
    default: "comfortable",
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.appearance.density",
      description: "setting.appearance.density.description",
    },
    keywords: ["compact", "dense", "spacing", "rows"],
    page: "appearance",
    group: "layout",
    order: 1,
    ui: {
      options: [
        { id: "comfortable", i18n: "setting.option.density.comfortable" },
        { id: "compact", i18n: "setting.option.density.compact" },
        { id: "dense", i18n: "setting.option.density.dense" },
      ],
    },
    surfaces: ["console"],
  },
  "appearance.sidebar": {
    type: "enum",
    default: "auto",
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.appearance.sidebar",
      description: "setting.appearance.sidebar.description",
    },
    keywords: ["navigation", "menu", "collapse"],
    page: "appearance",
    group: "layout",
    order: 2,
    ui: {
      options: [
        { id: "auto", i18n: "setting.option.sidebar.auto" },
        { id: "expanded", i18n: "setting.option.sidebar.expanded" },
        { id: "collapsed", i18n: "setting.option.sidebar.collapsed" },
      ],
    },
    surfaces: ["console"],
  },
  "locale.dateFormat": {
    type: "enum",
    default: "locale",
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.locale.dateFormat",
      description: "setting.locale.dateFormat.description",
    },
    keywords: ["date", "day", "month"],
    page: "appearance",
    group: "formats",
    order: 1,
    ui: {
      options: [
        { id: "locale", i18n: "setting.option.dateFormat.locale" },
        { id: "dmy", i18n: "setting.option.dateFormat.dmy" },
        { id: "mdy", i18n: "setting.option.dateFormat.mdy" },
        { id: "ymd", i18n: "setting.option.dateFormat.ymd" },
      ],
    },
    surfaces: ["console", "mobile"],
  },
  "locale.timeFormat": {
    type: "enum",
    default: "locale",
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.locale.timeFormat",
      description: "setting.locale.timeFormat.description",
    },
    keywords: ["time", "clock", "24-hour", "12-hour"],
    page: "appearance",
    group: "formats",
    order: 2,
    ui: {
      options: [
        { id: "locale", i18n: "setting.option.timeFormat.locale" },
        { id: "h12", i18n: "setting.option.timeFormat.h12" },
        { id: "h24", i18n: "setting.option.timeFormat.h24" },
      ],
    },
    surfaces: ["console", "mobile"],
  },
  "locale.timezone": {
    type: "string",
    default: "academy",
    scopes: ["user"],
    permission: {},
    // "academy" (the academy's own zone) or an IANA zone the runtime knows.
    validate: (v) => {
      if (v === "academy") return null;
      try {
        return Intl.DateTimeFormat("en", { timeZone: String(v) }).resolvedOptions().timeZone
          ? null
          : "must be a time zone such as Asia/Dubai";
      } catch {
        return "must be a time zone such as Asia/Dubai";
      }
    },
    sensitivity: "public",
    i18n: {
      label: "setting.locale.timezone",
      description: "setting.locale.timezone.description",
    },
    keywords: ["timezone", "time zone", "clock"],
    page: "appearance",
    group: "formats",
    order: 3,
    surfaces: ["console", "mobile"],
  },
  /**
   * The member's product-analytics choice in the app (TASKLIST S.47): kept per person so it
   * follows them to every device. The app's consent sheet and this key stay in step
   * (`apps/mobile/lib/preferences-sync.tsx`); before sign-in only the device's choice applies.
   * The history of the key is the consent record (who, when, before → after).
   */
  "privacy.analytics": {
    type: "enum",
    default: "unset",
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.privacy.analytics",
      description: "setting.privacy.analytics.description",
    },
    keywords: ["analytics", "consent", "privacy", "tracking"],
    page: "privacy",
    group: "analytics",
    order: 1,
    ui: {
      options: [
        { id: "unset", i18n: "setting.option.analytics.unset" },
        { id: "granted", i18n: "setting.option.analytics.granted" },
        { id: "denied", i18n: "setting.option.analytics.denied" },
      ],
    },
    surfaces: ["mobile"],
  },
  "tours.autoplay": {
    type: "boolean",
    default: true,
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.tours.autoplay",
      description: "setting.tours.autoplay.description",
    },
    keywords: ["tour", "walkthrough", "onboarding", "intro"],
    page: "appearance",
    group: "tours",
    order: 1,
    surfaces: ["console", "mobile"],
  },
  // Spec 053: which stories this person has seen — coded ids only, written by the player.
  "tours.seen": {
    type: "json",
    default: EMPTY_TOURS,
    scopes: ["user"],
    permission: {},
    validate: validateToursValue,
    sensitivity: "public",
    i18n: { label: "setting.tours.seen" },
    page: "appearance",
    group: "tours",
    order: 2,
    ui: { customPage: "tours" },
    surfaces: ["console", "mobile"],
  },
  // Spec 056: table layouts (page size, columns, views) per person, across devices.
  "tables.layouts": {
    type: "json",
    default: EMPTY_TABLE_LAYOUTS,
    scopes: ["user"],
    permission: {},
    validate: validateTableLayouts,
    sensitivity: "public",
    i18n: { label: "setting.tables.layouts" },
    page: "appearance",
    group: "tables",
    order: 3,
    ui: { customPage: "tables" },
    surfaces: ["console"],
  },
  "ui.onboardingChecklist.dismissed": {
    type: "boolean",
    default: false,
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    perTenantUser: true,
    page: "ui",
    group: "dismissed",
    order: 1,
    surfaces: ["console"],
    i18n: { label: "setting.ui.onboardingChecklist.dismissed" },
  },
  "ui.supportNotice.dismissed": {
    type: "string[]",
    default: [],
    scopes: ["user"],
    permission: {},
    perTenantUser: true,
    validate: (v) =>
      Array.isArray(v) &&
      v.length <= 20 &&
      v.every((x) => typeof x === "string" && x.length > 0 && x.length <= 64)
        ? null
        : "at most 20 short ids",
    sensitivity: "public",
    page: "ui",
    group: "dismissed",
    order: 2,
    surfaces: ["console"],
    i18n: { label: "setting.ui.supportNotice.dismissed" },
  },
});
