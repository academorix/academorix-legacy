import {
  ACADEMY_MIN_LENGTH_CEILING,
  ACADEMY_SESSION_MIN_HOURS,
  checkAcademySecurityValues,
  DEFAULT_GRACE_DAYS,
  PLATFORM_PASSWORD_MINIMUM,
  PLATFORM_SESSION_MAX_HOURS,
  PROTECTED_ROLES,
} from "@academorix/identity";

/*
 * identity's settings (spec 044 Requirements 5.7 and 7.1): the academy Security Policy as
 * Stricter-Only Keys of the settings framework (spec 049). An academy may only tighten them —
 * the framework refuses a weaker value with `failedPrecondition` naming the parent bound, and the
 * `validate` hooks below name the PLATFORM bound (`checkAcademySecurityValues`).
 *
 * Settings → Security in the console is 049's shared renderer over these definitions (page
 * "security", group per concern), each field showing the bound it may not cross.
 */

/** A definition in 049's `SettingDefinition` shape (without `key`). */
type Def = {
  type: "boolean" | "integer" | "string[]";
  default: unknown;
  scopes: ("platform" | "tenant")[];
  permission: Partial<Record<"platform" | "tenant", string>>;
  validate?(value: unknown): string | null;
  sensitivity: "public";
  i18n: { label: string; description?: string };
  page: string;
  group: string;
  order?: number;
  ui?: {
    control?: "switch" | "number" | "multiselect";
    options?: readonly { id: string; i18n: string }[];
    min?: number;
    max?: number;
  };
  surfaces: ("console" | "mobile")[];
  lockable?: boolean;
  stricterOnly?: { kind: "min" | "max" | "superset" | "true" };
};

const bound = (field: Parameters<typeof checkAcademySecurityValues>[0]) => {
  const v = checkAcademySecurityValues(field)[0];
  return v ? `must be ${v.bound}` : null;
};

const SETTINGS_PERMISSION = { platform: "platform.settings.edit", tenant: "settings.tenant.edit" };

// INTEGRATION(049): `export default defineSettings("security", SECURITY_SETTINGS)` from
// `@academorix/settings` once the framework exists; the shape below is its SettingDefinition.
export const SECURITY_SETTINGS = {
  "password.minLength": {
    type: "integer",
    default: PLATFORM_PASSWORD_MINIMUM.minLength,
    scopes: ["platform", "tenant"],
    permission: SETTINGS_PERMISSION,
    validate: (v) => bound({ minLength: v as number }),
    sensitivity: "public",
    i18n: {
      label: "settings.security.password.minLength",
      description: "settings.security.password.minLengthHelp",
    },
    page: "security",
    group: "password",
    order: 1,
    ui: {
      control: "number",
      min: PLATFORM_PASSWORD_MINIMUM.minLength,
      max: ACADEMY_MIN_LENGTH_CEILING,
    },
    surfaces: ["console"],
    stricterOnly: { kind: "min" },
  },
  "password.breachCheck": {
    type: "boolean",
    default: true,
    scopes: ["platform", "tenant"],
    permission: SETTINGS_PERMISSION,
    validate: (v) => bound({ breachCheck: v as boolean }),
    sensitivity: "public",
    i18n: { label: "settings.security.password.breachCheck" },
    page: "security",
    group: "password",
    order: 2,
    ui: { control: "switch" },
    surfaces: ["console"],
    stricterOnly: { kind: "true" },
  },
  "session.maxAgeHours": {
    type: "integer",
    default: PLATFORM_SESSION_MAX_HOURS,
    scopes: ["platform", "tenant"],
    permission: SETTINGS_PERMISSION,
    validate: (v) => bound({ sessionMaxAgeHours: v as number }),
    sensitivity: "public",
    i18n: {
      label: "settings.security.session.maxAgeHours",
      description: "settings.security.session.maxAgeHoursHelp",
    },
    page: "security",
    group: "session",
    order: 1,
    ui: { control: "number", min: ACADEMY_SESSION_MIN_HOURS, max: PLATFORM_SESSION_MAX_HOURS },
    surfaces: ["console"],
    stricterOnly: { kind: "max" },
  },
  "factor.requireFor": {
    type: "string[]",
    default: [],
    scopes: ["platform", "tenant"],
    permission: SETTINGS_PERMISSION,
    validate: (v) =>
      Array.isArray(v) && v.every((r) => (PROTECTED_ROLES as readonly string[]).includes(r))
        ? null
        : "must be protected roles",
    sensitivity: "public",
    i18n: { label: "settings.security.factor.requireFor" },
    page: "security",
    group: "factor",
    order: 1,
    ui: {
      control: "multiselect",
      options: PROTECTED_ROLES.map((r) => ({ id: r, i18n: `settings.security.role.${r}` })),
    },
    surfaces: ["console"],
    stricterOnly: { kind: "superset" },
  },
  "factor.graceDays": {
    type: "integer",
    default: DEFAULT_GRACE_DAYS,
    scopes: ["platform", "tenant"],
    permission: SETTINGS_PERMISSION,
    validate: (v) =>
      Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 30 ? null : "must be 0–30",
    sensitivity: "public",
    i18n: { label: "settings.security.factor.graceDays" },
    page: "security",
    group: "factor",
    order: 2,
    ui: { control: "number", min: 0, max: 30 },
    surfaces: ["console"],
    // A shorter grace period is stricter.
    stricterOnly: { kind: "max" },
  },
} satisfies Record<string, Def>;
