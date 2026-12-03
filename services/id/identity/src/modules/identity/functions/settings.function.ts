import { CONSOLE_ROLE_KEYS } from "@academorix/iam";
import {
  DEFAULT_STEP_UP_POLICY,
  EMPTY_DASHBOARD_LAYOUTS,
  APP_ICON_VARIANTS,
  DEFAULT_APP_ICON,
  EMPTY_DISMISSALS,
  EMPTY_CONSOLE_LAYOUT,
  EMPTY_CONSOLE_LAYOUT_ROLE_DEFAULTS,
  EMPTY_PINNED_PAGES,
  EMPTY_SHARED_TABLE_VIEWS,
  EMPTY_TABLE_LAYOUTS,
  EMPTY_TOURS,
  SIGN_IN_METHODS,
  SIGNUP_INVITE_ONLY_SETTING_KEY,
  isSignInMethod,
  stepUpPolicyProblem,
  validateDashboardLayouts,
  validateDismissals,
  validateConsoleLayout,
  validateConsoleLayoutRoleDefaults,
  validatePinnedPages,
  validateSharedTableViews,
  validateTableLayouts,
  validateToursValue,
} from "@academorix/domain";
import { checkAcademySecurityValues } from "@academorix/identity";
import { defineSettings } from "@academorix/settings";
import { DEFAULT_APPEARANCE, MODE_PREFERENCES, TEXT_SIZES } from "@academorix/theming";
import { VENDORED_PRESETS } from "@academorix/theming/presets";

import {
  TRUSTED_DEVICE_DAY_OPTIONS,
  TRUSTED_DEVICE_DEFAULT_OPTION,
} from "../actions/trusted-device-days";

/*
 * The emailed step-up code's numbers (ID-D11, ACA-1447): platform settings, never an academy override
 * (a security rule is not loosened by an academy). The constants in step-up.ts are the SEED and the
 * FALLBACK; `step-up-policy.ts` reads the settings. A stored value outside these bounds reads as the
 * seed. Resend wait: asking again inside it sends nothing new. Send limit: codes one person may be sent
 * in 15 minutes. (The code's life, `identity.stepUp.codeMinutes`, is its own setting, ACA-1104.)
 */
export const STEP_UP_NUMBERS = {
  resendSeconds: { default: 30, min: 10, max: 300 },
  sendLimit: { default: 3, min: 1, max: 10 },
} as const;
export type StepUpNumber = keyof typeof STEP_UP_NUMBERS;

/** Why `v` is not an allowed value (null = allowed): a whole number inside the bounds. */
export function stepUpNumberProblem(name: StepUpNumber, v: unknown): string | null {
  const n = STEP_UP_NUMBERS[name];
  return typeof v === "number" && Number.isInteger(v) && v >= n.min && v <= n.max
    ? null
    : `Choose a whole number from ${n.min} to ${n.max}`;
}

/*
 * identity's settings (spec 049 Definitions File — data and pure validators only, never an
 * Encore primitive; the Settings Service and `pnpm academorix gen settings` import it).
 *
 * Security policy (spec 044 Req 5; 049 Req 3.3): the platform floor is the default and the
 * platform scope (operators); an academy may only make each key stricter. Identity reads the
 * Effective Values with `settings.tenantValues` (`security-settings.ts`).
 *
 * Appearance keys owned here: digits, the user's language, and spec 043's Appearance
 * Preference (`appearance.mode`, `appearance.preset`, `appearance.textSize`) — read and written
 * through `appearance.ts` (`/identity/me/appearance`), which the appearance editor uses.
 */

const TENANT_EDIT = "settings.tenant.edit";

/** spec 044: names the PLATFORM bound a value crosses (the framework names the parent bound). */
const platformBound = (field: Parameters<typeof checkAcademySecurityValues>[0]) => {
  const v = checkAcademySecurityValues(field)[0];
  return v ? `must be ${v.bound}` : null;
};

const PRESETS = new Set<unknown>(["academy", ...VENDORED_PRESETS.map((p) => p.id)]);

/** spec 043 Appearance Preference rules (also `appearance.ts`'s up-front check). */
export const appearanceRules = {
  mode: (v: unknown) =>
    (MODE_PREFERENCES as readonly unknown[]).includes(v) ? null : "mode is light | dark | system",
  preset: (v: unknown) => (PRESETS.has(v) ? null : "unknown colour preset"),
  textSize: (v: unknown) =>
    (TEXT_SIZES as readonly unknown[]).includes(v) ? null : "textSize is sm | md | lg | xl",
} as const;

/** The platform maximum session lifetime academies may shorten: 30 days (owner default). */
export const PLATFORM_MAX_SESSION_HOURS = 24 * 30;

export const STEP_UP_CODE_MINUTES_MIN = 5;
export const STEP_UP_CODE_MINUTES_MAX = 15;

export default defineSettings("identity", {
  // ACA-2135 (owner, 23 Nov 2026): "Sign-up by invitation only". Ops-global, operators only, OFF by
  // default: a visitor may create an account and found an academy (founding while places remain,
  // else the standard trial). On, an account and an academy need an operator-issued invitation and
  // the landing's "Start free trial" reads "Book a demo". Read through lib/signup-policy.ts; a local
  // or test sandbox (`envConfig().signupOpen`) stays open whatever it says.
  [SIGNUP_INVITE_ONLY_SETTING_KEY]: {
    type: "boolean",
    default: false,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: {
      label: "setting.signup.inviteOnly",
      description: "setting.signup.inviteOnly.description",
    },
    keywords: ["sign-up", "signup", "invitation", "invite only", "trial", "book a demo"],
    page: "platform",
    group: "signup",
    order: 1,
    surfaces: ["console"],
  },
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
    // owner decision 2026-10-18; front_desk added by owner decision P-10 (2026-11-10)
    default: ["owner", "admin", "finance", "front_desk"],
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
  // ACA-2768: how long a member's self-serve recovery waits before their second step is removed
  // (member-recovery.ts). 72 hours is the platform default AND the floor; an academy may only
  // lengthen it (stricterOnly max), and a member in several academies waits the longest of them
  // (member-recovery-rule.ts `memberRecoveryWaitHours`, whose bounds these numbers equal).
  "security.recovery.waitHours": {
    type: "integer",
    default: 72,
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 72 && Number(v) <= 720
        ? null
        : "Choose a whole number of hours from 72 to 720",
    sensitivity: "public",
    stricterOnly: { kind: "max" },
    i18n: {
      label: "setting.security.recovery.waitHours",
      description: "setting.security.recovery.waitHours.description",
    },
    keywords: ["recovery", "lost phone", "passkey", "second step", "wait", "security"],
    page: "security",
    group: "factor",
    order: 3,
    ui: { control: "number", min: 72, max: 720, unit: "setting.unit.hours" },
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
  /**
   * The console locks itself after this many minutes without activity (CTO 27 Nov 2026; the lock
   * screen in ui.md). The session stays signed in; a second factor unlocks it. 5 to 60, default 15.
   * Read by identity (session-lock.ts) for `GET /identity/me/session-lock`.
   */
  "security.idleLock.minutes": {
    type: "integer",
    default: 15,
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    validate: (v) =>
      typeof v === "number" && Number.isInteger(v) && v >= 5 && v <= 60
        ? null
        : "between 5 and 60 minutes",
    sensitivity: "public",
    i18n: {
      label: "setting.security.idleLock.minutes",
      description: "setting.security.idleLock.minutes.description",
    },
    keywords: ["lock", "idle", "timeout", "screen lock"],
    page: "security",
    group: "session",
    order: 2,
    ui: { min: 5, max: 60, unit: "setting.unit.minutes" },
    surfaces: ["console"],
  },
  /*
   * ACA-2770: "Don't ask again on this device" (identity/trusted-device-rule.ts). The platform scope is
   * the realm policy (Ops): off, 7, 14 or 30 days, 30 by default (the default ruling: members only, up
   * to 30 days); an academy may only shorten it, and a member's shortest academy wins. Never for
   * operators or authority officials, whatever is set here. Read by identity at every trust and use.
   */
  "security.trustedDevice.days": {
    type: "enum",
    default: TRUSTED_DEVICE_DEFAULT_OPTION,
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    stricterOnly: { kind: "rank" },
    i18n: {
      label: "setting.security.trustedDevice.days",
      description: "setting.security.trustedDevice.days.description",
    },
    keywords: ["trusted device", "remember device", "don't ask again", "2fa", "two-factor"],
    page: "security",
    group: "trustedDevice",
    order: 1,
    // Strictest first (the `rank` comparator).
    ui: {
      options: TRUSTED_DEVICE_DAY_OPTIONS.map((id) => ({
        id,
        i18n: `setting.option.trustedDeviceDays.${id}`,
      })),
    },
    surfaces: ["console"],
  },
  /** ACA-2770: roles that are always asked for the second step, on every device (a superset only). */
  "security.trustedDevice.alwaysAsk": {
    type: "string[]",
    default: [],
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    stricterOnly: { kind: "superset" },
    i18n: {
      label: "setting.security.trustedDevice.alwaysAsk",
      description: "setting.security.trustedDevice.alwaysAsk.description",
    },
    keywords: ["trusted device", "always ask", "2fa", "two-factor"],
    page: "security",
    group: "trustedDevice",
    order: 2,
    ui: {
      options: CONSOLE_ROLE_KEYS.map((r) => ({ id: r, i18n: `setting.option.role.${r}` })),
    },
    surfaces: ["console"],
  },
  /** 16.6: a staff invite is accepted only by an account verified with UAE PASS (SOP2/3); iam enforces it. */
  "security.staff.requireVerifiedIdentity": {
    type: "boolean",
    default: false,
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    stricterOnly: { kind: "true" },
    i18n: {
      label: "setting.security.staff.requireVerifiedIdentity",
      description: "setting.security.staff.requireVerifiedIdentity.description",
    },
    keywords: ["uae pass", "emirates id", "verified", "onboarding"],
    page: "security",
    group: "staffIdentity",
    order: 1,
    surfaces: ["console"],
  },
  /*
   * ACA-1463 (ID-D13, CTO decision on the owner's 16 Nov enterprise single sign-on ruling): the
   * realm sign-in policy as settings. The platform scope is Ops' default and the FLOOR; an academy
   * may only tighten it (an organization's saved policy is tightened to it when applied,
   * sign-in-policy-rules.ts). An academy keeps its older keys (`security.session.maxAgeHours`,
   * `security.factor.requireFor`) until it turns `security.signIn.realmPolicy` on, which copies
   * them in first (PUT /identity/academy/sign-in-policy).
   */
  "security.signIn.realmPolicy": {
    type: "boolean",
    default: false,
    scopes: ["tenant"],
    permission: { tenant: TENANT_EDIT },
    writtenBy: "PUT /identity/academy/sign-in-policy",
    sensitivity: "public",
    i18n: {
      label: "setting.security.signIn.realmPolicy",
      description: "setting.security.signIn.realmPolicy.description",
    },
    keywords: ["sign-in", "sso", "single sign-on", "policy"],
    page: "security",
    group: "signIn",
    order: 1,
    surfaces: ["console"],
  },
  "security.signIn.methods": {
    type: "string[]",
    default: [...SIGN_IN_METHODS],
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    // Stricter-only as a subset: a scope may remove ways in, never add one its parent leaves out.
    validate: (v, { parent }) => {
      if (!Array.isArray(v) || !v.length || !v.every(isSignInMethod))
        return "choose at least one known way to sign in";
      if (Array.isArray(parent) && v.some((m) => !parent.includes(m)))
        return `only ways the platform allows: ${parent.join(", ")}`;
      return null;
    },
    sensitivity: "public",
    i18n: {
      label: "setting.security.signIn.methods",
      description: "setting.security.signIn.methods.description",
    },
    keywords: ["sign-in", "passkey", "password", "sso"],
    page: "security",
    group: "signIn",
    order: 2,
    ui: {
      control: "multiselect",
      options: SIGN_IN_METHODS.map((m) => ({ id: m, i18n: `setting.option.signInMethod.${m}` })),
    },
    surfaces: ["console"],
  },
  "security.signIn.sso.required": {
    type: "boolean",
    default: false,
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    stricterOnly: { kind: "true" },
    i18n: {
      label: "setting.security.signIn.sso.required",
      description: "setting.security.signIn.sso.required.description",
    },
    keywords: ["sso", "single sign-on", "saml", "oidc"],
    page: "security",
    group: "signIn",
    order: 3,
    surfaces: ["console"],
  },
  "security.signIn.secondFactor": {
    type: "enum",
    default: "off",
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    stricterOnly: { kind: "rank" },
    i18n: {
      label: "setting.security.signIn.secondFactor",
      description: "setting.security.signIn.secondFactor.description",
    },
    keywords: ["2fa", "passkey", "two-factor"],
    page: "security",
    group: "signIn",
    order: 4,
    // Strictest first (the `rank` comparator).
    ui: {
      options: (["everyone", "staff", "off"] as const).map((id) => ({
        id,
        i18n: `setting.option.signInFactor.${id}`,
      })),
    },
    surfaces: ["console"],
  },
  "security.signIn.idleMinutes": {
    type: "integer",
    default: 7 * 24 * 60,
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    validate: (v) =>
      typeof v === "number" && v >= 5 && v <= 7 * 24 * 60 ? null : "between 5 and 10080",
    sensitivity: "public",
    stricterOnly: { kind: "max" },
    i18n: {
      label: "setting.security.signIn.idleMinutes",
      description: "setting.security.signIn.idleMinutes.description",
    },
    keywords: ["idle", "inactivity", "timeout"],
    page: "security",
    group: "signIn",
    order: 5,
    ui: { min: 5, max: 7 * 24 * 60, unit: "setting.unit.minutes" },
    surfaces: ["console"],
  },
  "security.signIn.absoluteHours": {
    type: "integer",
    default: PLATFORM_MAX_SESSION_HOURS,
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    validate: (v) =>
      typeof v === "number" && v >= 1 && v <= PLATFORM_MAX_SESSION_HOURS
        ? null
        : `between 1 and ${PLATFORM_MAX_SESSION_HOURS}`,
    sensitivity: "public",
    stricterOnly: { kind: "max" },
    i18n: {
      label: "setting.security.signIn.absoluteHours",
      description: "setting.security.signIn.absoluteHours.description",
    },
    keywords: ["session", "sign out"],
    page: "security",
    group: "signIn",
    order: 6,
    ui: { min: 1, max: PLATFORM_MAX_SESSION_HOURS, unit: "setting.unit.hours" },
    surfaces: ["console"],
  },
  "security.signIn.stepUpMinutes": {
    type: "integer",
    default: 10,
    scopes: ["platform", "tenant"],
    permission: { tenant: TENANT_EDIT },
    validate: (v) => (typeof v === "number" && v >= 1 && v <= 60 ? null : "between 1 and 60"),
    sensitivity: "public",
    stricterOnly: { kind: "max" },
    i18n: {
      label: "setting.security.signIn.stepUpMinutes",
      description: "setting.security.signIn.stepUpMinutes.description",
    },
    keywords: ["step-up", "confirm", "sensitive"],
    page: "security",
    group: "signIn",
    order: 7,
    ui: { min: 1, max: 60, unit: "setting.unit.minutes" },
    surfaces: ["console"],
  },
  // ACA-3565: the academy's own "Confirm it's you" rows (refunds above an amount, deleting a team,
  // messaging all families, changing a role). Edited on its own page (/settings/step-up, board
  // SettingsStepUp); each service reads it through `settings.tenantValues` when the platform flag
  // `security.stepUpPolicy` is on (the rule: @academorix/domain step-up-policy.ts). Public: it says
  // which acts ask, nothing about a person. Writing it asks a fresh passkey or app code itself
  // (platform/settings write.service.ts), so a borrowed session can't switch the checks off first.
  "security.stepUp.actions": {
    type: "json",
    default: DEFAULT_STEP_UP_POLICY,
    scopes: ["tenant"],
    permission: { tenant: TENANT_EDIT },
    validate: (v) => stepUpPolicyProblem(v),
    sensitivity: "public",
    i18n: { label: "console.security.confirm.title" },
    keywords: ["step-up", "confirm", "passkey", "refund", "role"],
    page: "security",
    group: "signIn",
    order: 8,
    ui: { customPage: "step-up" },
    surfaces: ["console"],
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
    keywords: [
      "language",
      "arabic",
      "english",
      "russian",
      "hindi",
      "urdu",
      "bengali",
      "malayalam",
      "filipino",
      "persian",
      "chinese",
      "french",
      "spanish",
      "portuguese",
      "german",
      "turkish",
    ],
    page: "appearance",
    group: "language",
    order: 1,
    ui: {
      options: [
        { id: "en", i18n: "setting.option.locale.en" },
        { id: "ar", i18n: "setting.option.locale.ar" },
        { id: "ru", i18n: "setting.option.locale.ru" },
        { id: "hi", i18n: "setting.option.locale.hi" },
        { id: "ur", i18n: "setting.option.locale.ur" },
        { id: "bn", i18n: "setting.option.locale.bn" },
        { id: "ml", i18n: "setting.option.locale.ml" },
        { id: "fil", i18n: "setting.option.locale.fil" },
        { id: "fa", i18n: "setting.option.locale.fa" },
        { id: "zh-Hans", i18n: "setting.option.locale.zh-Hans" },
        { id: "fr", i18n: "setting.option.locale.fr" },
        { id: "es", i18n: "setting.option.locale.es" },
        { id: "pt-BR", i18n: "setting.option.locale.pt-BR" },
        { id: "de", i18n: "setting.option.locale.de" },
        { id: "tr", i18n: "setting.option.locale.tr" },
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
  // Console revamp R1-04a (plan decisions 16, 17): the rail style, one model and three renderers;
  // Grouped is the default. Personal, like theme and row height.
  "appearance.navigation": {
    type: "enum",
    default: "grouped",
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.appearance.navigation",
      description: "setting.appearance.navigation.description",
    },
    keywords: ["navigation", "rail", "sidebar", "menu", "layout"],
    page: "appearance",
    group: "layout",
    order: 5,
    ui: {
      options: [
        { id: "grouped", i18n: "setting.option.navigation.grouped" },
        { id: "two-level", i18n: "setting.option.navigation.twoLevel" },
        { id: "workspace", i18n: "setting.option.navigation.workspace" },
      ],
    },
    surfaces: ["console"],
  },
  // Console revamp R1-04: pages a person pinned to the rail, in order (nav item ids only).
  "appearance.pinned": {
    type: "json",
    default: EMPTY_PINNED_PAGES,
    scopes: ["user"],
    permission: {},
    validate: validatePinnedPages,
    sensitivity: "public",
    i18n: { label: "setting.appearance.pinned" },
    page: "appearance",
    group: "layout",
    order: 6,
    ui: { customPage: "rail" },
    surfaces: ["console"],
  },
  // R1-24 layout mode (decisions 22 and 29): the person's own arrangement of the rail, the top bar
  // and the settings list; ids only, shape and the "never hidden" pages checked by the validator.
  "appearance.layout": {
    type: "json",
    default: EMPTY_CONSOLE_LAYOUT,
    scopes: ["user"],
    permission: {},
    validate: validateConsoleLayout,
    sensitivity: "public",
    i18n: { label: "setting.appearance.layout" },
    page: "appearance",
    group: "layout",
    order: 9,
    ui: { customPage: "arrange" },
    surfaces: ["console"],
  },
  // R1-24: the academy's starting layout per console role, set by owners and admins (the registry
  // has no role level, so the roles live inside one academy value).
  "appearance.layout.roleDefaults": {
    type: "json",
    default: EMPTY_CONSOLE_LAYOUT_ROLE_DEFAULTS,
    scopes: ["tenant"],
    permission: { tenant: TENANT_EDIT },
    validate: validateConsoleLayoutRoleDefaults,
    sensitivity: "public",
    i18n: { label: "setting.appearance.layout.roleDefaults" },
    page: "appearance",
    group: "layout",
    order: 10,
    ui: { customPage: "arrange" },
    surfaces: ["console"],
  },
  // B8 (owner, 17 Nov): the banner at the top of each settings page. On by default; the console
  // treats it as off while row height is Dense. Folded, only the banner's foot row remains.
  "appearance.settingsPictures": {
    type: "boolean",
    default: true,
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.appearance.settingsPictures",
      description: "setting.appearance.settingsPictures.description",
    },
    keywords: ["banner", "pictures", "images", "settings"],
    page: "appearance",
    group: "layout",
    order: 8,
    surfaces: ["console"],
  },

  // Console preferences (PREF-AUTOCLOSE, PREF-SINGLEKEY; owner decisions 2026-11-11): personal,
  // so they follow the person to every browser (apps/academorix/console preferences-model.ts).
  "console.autoClose": {
    type: "enum",
    default: "10",
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.console.autoClose",
      description: "setting.console.autoClose.description",
    },
    keywords: ["close", "drawer", "wizard", "timer", "seconds"],
    page: "appearance",
    group: "layout",
    order: 3,
    ui: {
      options: [
        { id: "off", i18n: "setting.option.autoClose.off" },
        { id: "5", i18n: "setting.option.autoClose.5" },
        { id: "10", i18n: "setting.option.autoClose.10" },
        { id: "20", i18n: "setting.option.autoClose.20" },
      ],
    },
    surfaces: ["console"],
  },
  // WCAG 2.1.4 Character Key Shortcuts: one-key shortcuts can be turned off (default on).
  "console.singleKeyShortcuts": {
    type: "enum",
    default: "on",
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.console.singleKeyShortcuts",
      description: "setting.console.singleKeyShortcuts.description",
    },
    keywords: ["keyboard", "shortcuts", "keys", "speech input", "accessibility"],
    page: "appearance",
    group: "layout",
    order: 4,
    ui: {
      options: [
        { id: "on", i18n: "setting.option.singleKeyShortcuts.on" },
        { id: "off", i18n: "setting.option.singleKeyShortcuts.off" },
      ],
    },
    surfaces: ["console"],
  },
  // Spec 043 Appearance Preference: personal, edited in the appearance editor (custom page).
  "appearance.mode": {
    type: "string",
    default: DEFAULT_APPEARANCE.mode,
    scopes: ["user"],
    permission: {},
    validate: appearanceRules.mode,
    sensitivity: "public",
    i18n: { label: "setting.appearance.mode", description: "setting.appearance.mode.description" },
    keywords: ["dark", "light", "theme"],
    page: "appearance",
    group: "theme",
    order: 1,
    ui: { customPage: "appearance" },
    surfaces: ["console", "mobile"],
  },
  "appearance.preset": {
    type: "string",
    default: DEFAULT_APPEARANCE.preset,
    scopes: ["user"],
    permission: {},
    validate: appearanceRules.preset,
    sensitivity: "public",
    i18n: {
      label: "setting.appearance.preset",
      description: "setting.appearance.preset.description",
    },
    keywords: ["colour", "color", "theme"],
    page: "appearance",
    group: "theme",
    order: 2,
    ui: { customPage: "appearance" },
    surfaces: ["console", "mobile"],
  },
  "appearance.textSize": {
    type: "string",
    default: DEFAULT_APPEARANCE.textSize,
    scopes: ["user"],
    permission: {},
    validate: appearanceRules.textSize,
    sensitivity: "public",
    i18n: {
      label: "setting.appearance.textSize",
      description: "setting.appearance.textSize.description",
    },
    keywords: ["text", "font", "size"],
    page: "appearance",
    group: "theme",
    order: 3,
    ui: { customPage: "appearance" },
    surfaces: ["console", "mobile"],
  },
  // spec 057 V.24: member overrides of the device's reduce-motion and the app's haptics.
  "appearance.reduceMotion": {
    type: "enum",
    default: "system",
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.appearance.reduceMotion",
      description: "setting.appearance.reduceMotion.description",
    },
    keywords: ["motion", "animation", "accessibility"],
    page: "appearance",
    group: "theme",
    order: 4,
    ui: {
      options: [
        { id: "system", i18n: "setting.option.reduceMotion.system" },
        { id: "reduce", i18n: "setting.option.reduceMotion.reduce" },
        { id: "full", i18n: "setting.option.reduceMotion.full" },
      ],
    },
    surfaces: ["mobile"],
  },
  "appearance.haptics": {
    type: "boolean",
    default: true,
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.appearance.haptics",
      description: "setting.appearance.haptics.description",
    },
    keywords: ["haptics", "vibration", "accessibility"],
    page: "appearance",
    group: "theme",
    order: 5,
    surfaces: ["mobile"],
  },
  // spec 057 §3.4: academy default + member choice; the applied icon is device state. No
  // planGate — a gate would also block the member scope, which the brief keeps always available.
  "appearance.appIcon": {
    type: "enum",
    default: DEFAULT_APP_ICON,
    scopes: ["tenant", "user"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    lockable: true,
    i18n: {
      label: "setting.appearance.appIcon",
      description: "setting.appearance.appIcon.description",
    },
    keywords: ["icon", "home screen", "logo"],
    page: "appearance",
    group: "icon",
    order: 1,
    ui: { options: APP_ICON_VARIANTS },
    surfaces: ["console", "mobile"],
  },
  // Owner, 17 Nov (UI-STANDARD-NOTICE P3, P7): the person's choice with the academy's default and
  // lock. Display only: emails, PDFs and notices to other people keep the month as a word.
  "locale.dateFormat": {
    type: "enum",
    default: "locale",
    scopes: ["tenant", "user"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    lockable: true,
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
        { id: "d-mon-y", i18n: "setting.option.dateFormat.dMonY" },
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
    scopes: ["tenant", "user"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    lockable: true,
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
  // Owner, 17 Nov (P4, P7): "academy" (the academy's own zone, the default) or an IANA zone the
  // runtime knows. "device" (the device's zone) waits until the console and mobile formatters
  // resolve it: today they hand the value to Intl as a zone, which throws (check 212030).
  "locale.timezone": {
    type: "string",
    default: "academy",
    scopes: ["tenant", "user"],
    permission: { tenant: TENANT_EDIT },
    lockable: true,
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
  // spec 057 V.8: academy default + member choice. Islamic calendar is shown alongside the
  // Gregorian one (display only); weekStart "auto" follows the academy's country.
  "locale.calendar": {
    type: "enum",
    default: "gregory",
    scopes: ["tenant", "user"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    lockable: true,
    i18n: {
      label: "setting.locale.calendar",
      description: "setting.locale.calendar.description",
    },
    keywords: ["calendar", "hijri", "islamic", "gregorian"],
    page: "appearance",
    group: "formats",
    order: 4,
    ui: {
      options: [
        { id: "gregory", i18n: "setting.option.calendar.gregory" },
        { id: "islamic-umalqura", i18n: "setting.option.calendar.islamicUmalqura" },
      ],
    },
    surfaces: ["console", "mobile"],
  },
  "locale.weekStart": {
    type: "enum",
    default: "auto",
    scopes: ["tenant", "user"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    lockable: true,
    i18n: {
      label: "setting.locale.weekStart",
      description: "setting.locale.weekStart.description",
    },
    keywords: ["week", "monday", "saturday", "sunday"],
    page: "appearance",
    group: "formats",
    order: 5,
    ui: {
      options: [
        { id: "auto", i18n: "setting.option.weekStart.auto" },
        { id: "sat", i18n: "setting.option.weekStart.sat" },
        { id: "sun", i18n: "setting.option.weekStart.sun" },
        { id: "mon", i18n: "setting.option.weekStart.mon" },
      ],
    },
    surfaces: ["console", "mobile"],
  },
  // Owner, 17 Nov (P2, P7): how numbers are grouped and where the decimal mark sits. Display only:
  // nothing stored changes, a CSV keeps a plain decimal point, anything sent to someone else
  // follows the academy's and the recipient's language, and money still goes through formatMoney.
  "locale.numberFormat": {
    type: "enum",
    default: "locale",
    scopes: ["tenant", "user"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    lockable: true,
    i18n: {
      label: "setting.locale.numberFormat",
      description: "setting.locale.numberFormat.description",
    },
    keywords: ["numbers", "decimal", "thousands", "separator", "comma"],
    page: "appearance",
    group: "formats",
    order: 6,
    ui: {
      options: [
        { id: "locale", i18n: "setting.option.numberFormat.locale" },
        { id: "comma-dot", i18n: "setting.option.numberFormat.commaDot" },
        { id: "dot-comma", i18n: "setting.option.numberFormat.dotComma" },
        { id: "space-comma", i18n: "setting.option.numberFormat.spaceComma" },
      ],
    },
    surfaces: ["console", "mobile"],
  },
  // Owner, 17 Nov (P1, P7): a record that opens in a route drawer is drawn as a side panel (the
  // default) or as a full page with Back, at the same address. Work surfaces, wizards and create
  // flows keep their own layout; phones always open full screen, so the row is console only.
  "appearance.recordOpen": {
    type: "enum",
    default: "panel",
    scopes: ["tenant", "user"],
    permission: { tenant: TENANT_EDIT },
    sensitivity: "public",
    lockable: true,
    i18n: {
      label: "setting.appearance.recordOpen",
      description: "setting.appearance.recordOpen.description",
    },
    keywords: ["record", "panel", "drawer", "full page", "open"],
    page: "appearance",
    group: "layout",
    order: 10,
    ui: {
      options: [
        { id: "panel", i18n: "setting.option.recordOpen.panel" },
        { id: "page", i18n: "setting.option.recordOpen.page" },
      ],
    },
    surfaces: ["console"],
  },
  /**
   * The member's product-analytics choice in the app (TASKLIST S.47): kept per person so it
   * follows them to every device. The app's consent sheet and this key stay in step
   * (`apps/academorix/mobile/src/components/preferences-sync/preferences-sync.tsx`); before sign-in only the device's choice applies.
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
  // Spec 057 V.30: the account data export's policy (operators set it; members just ask).
  "privacy.dataExport.cooldownHours": {
    type: "integer",
    default: 24,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 720 ? null : "Choose 1 to 720",
    sensitivity: "public",
    i18n: {
      label: "setting.privacy.dataExport.cooldownHours",
      description: "setting.privacy.dataExport.cooldownHours.description",
    },
    keywords: ["data export", "privacy", "dsar", "download my data"],
    page: "privacy",
    group: "dataExport",
    order: 1,
    ui: { min: 1, max: 720, unit: "setting.unit.hours" },
    surfaces: ["console"],
  },
  // A signed storage URL lasts at most 7 days (168 h).
  "privacy.dataExport.linkHours": {
    type: "integer",
    default: 72,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 168 ? null : "Choose 1 to 168",
    sensitivity: "public",
    i18n: {
      label: "setting.privacy.dataExport.linkHours",
      description: "setting.privacy.dataExport.linkHours.description",
    },
    keywords: ["data export", "privacy", "link", "expiry"],
    page: "privacy",
    group: "dataExport",
    order: 2,
    ui: { min: 1, max: 168, unit: "setting.unit.hours" },
    surfaces: ["console"],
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
  // Row 15.36: notices this person closed (onboarding checklist, academy notice), every device.
  "ui.dismissals": {
    type: "json",
    default: EMPTY_DISMISSALS,
    scopes: ["user"],
    permission: {},
    validate: validateDismissals,
    sensitivity: "public",
    i18n: { label: "setting.ui.dismissals" },
    page: "appearance",
    group: "notices",
    order: 1,
    ui: { customPage: "notices" },
    surfaces: ["console"],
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
  // Spec 051 6.3: views the academy shares with every member, and the default one per table.
  // Every member reads it; only settings.tenant.edit holders write it.
  "tables.sharedViews": {
    type: "json",
    default: EMPTY_SHARED_TABLE_VIEWS,
    scopes: ["tenant"],
    permission: { tenant: TENANT_EDIT },
    validate: validateSharedTableViews,
    sensitivity: "public",
    i18n: { label: "setting.tables.sharedViews" },
    page: "appearance",
    group: "tables",
    order: 4,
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
  // Spec 051 §7 (row 12.27): Dashboard Studio layouts. The academy's value is every member's
  // default; a member's own value overrides it. Only settings.tenant.edit holders set the default.
  "dashboard.layouts": {
    type: "json",
    default: EMPTY_DASHBOARD_LAYOUTS,
    scopes: ["tenant", "user"],
    permission: { tenant: TENANT_EDIT },
    validate: validateDashboardLayouts,
    sensitivity: "public",
    i18n: { label: "setting.dashboard.layouts" },
    page: "appearance",
    group: "dashboards",
    order: 5,
    ui: { customPage: "dashboards" },
    surfaces: ["console"],
  },
  // ACA-2430 (owner decision 2026-11-26): Cloudflare Turnstile in front of sign-up and the web sign-in link. Platform
  // scope: every environment has its own Settings database, so dev, staging and production are
  // switched on one by one. Off until the owner has placed `TurnstileSecretKey` and the console's
  // `VITE_TURNSTILE_SITE_KEY`; identity/turnstile.ts reads it (60 s in-process).
  "security.turnstile.enforce": {
    type: "boolean",
    default: false,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: {
      label: "setting.security.turnstile.enforce",
      description: "setting.security.turnstile.enforce.description",
    },
    keywords: ["turnstile", "captcha", "bot", "sign-up", "magic link"],
    page: "security",
    group: "signup",
    order: 1,
    surfaces: ["console"],
  },
  "security.signup.newAccountsPerHour": {
    type: "integer",
    default: 300,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      typeof v === "number" && Number.isInteger(v) && v >= 10 && v <= 100_000
        ? null
        : "must be a whole number from 10 to 100000",
    sensitivity: "public",
    i18n: {
      label: "setting.security.signup.newAccountsPerHour",
      description: "setting.security.signup.newAccountsPerHour.description",
    },
    keywords: ["sign-up", "ceiling", "unverified", "accounts"],
    page: "security",
    group: "signup",
    order: 2,
    ui: { min: 10, max: 100_000 },
    surfaces: ["console"],
  },
  "security.turnstile.nativeMagicLinksPerHour": {
    type: "integer",
    default: 1000,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      typeof v === "number" && Number.isInteger(v) && v >= 10 && v <= 1_000_000
        ? null
        : "must be a whole number from 10 to 1000000",
    sensitivity: "public",
    i18n: {
      label: "setting.security.turnstile.nativeMagicLinksPerHour",
      description: "setting.security.turnstile.nativeMagicLinksPerHour.description",
    },
    keywords: ["turnstile", "native", "app", "magic link", "ceiling"],
    page: "security",
    group: "signup",
    order: 3,
    ui: { min: 10, max: 1_000_000 },
    surfaces: ["console"],
  },

  "identity.stepUp.codeMinutes": {
    type: "integer",
    default: 10,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) &&
      Number(v) >= STEP_UP_CODE_MINUTES_MIN &&
      Number(v) <= STEP_UP_CODE_MINUTES_MAX
        ? null
        : `Choose a whole number of minutes from ${STEP_UP_CODE_MINUTES_MIN} to ${STEP_UP_CODE_MINUTES_MAX}`,
    sensitivity: "public",
    i18n: {
      label: "setting.identity.stepUp.codeMinutes",
      description: "setting.identity.stepUp.codeMinutes.description",
    },
    keywords: ["step-up", "code", "email", "second factor", "expiry", "security"],
    page: "platform",
    group: "security",
    order: 1,
    ui: {
      control: "number",
      min: STEP_UP_CODE_MINUTES_MIN,
      max: STEP_UP_CODE_MINUTES_MAX,
      unit: "setting.unit.minutes",
    },
    surfaces: ["console"],
  },
  "identity.stepUp.resendSeconds": {
    type: "integer",
    default: STEP_UP_NUMBERS.resendSeconds.default,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) => stepUpNumberProblem("resendSeconds", v),
    sensitivity: "public",
    i18n: {
      label: "setting.identity.stepUp.resendSeconds",
      description: "setting.identity.stepUp.resendSeconds.description",
    },
    keywords: ["step-up", "code", "email", "resend", "wait", "security"],
    page: "platform",
    group: "security",
    order: 2,
    ui: {
      control: "number",
      min: STEP_UP_NUMBERS.resendSeconds.min,
      max: STEP_UP_NUMBERS.resendSeconds.max,
      unit: "setting.unit.seconds",
    },
    surfaces: ["console"],
  },
  "identity.stepUp.sendLimit": {
    type: "integer",
    default: STEP_UP_NUMBERS.sendLimit.default,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) => stepUpNumberProblem("sendLimit", v),
    sensitivity: "public",
    i18n: {
      label: "setting.identity.stepUp.sendLimit",
      description: "setting.identity.stepUp.sendLimit.description",
    },
    keywords: ["step-up", "code", "email", "send", "limit", "security"],
    page: "platform",
    group: "security",
    order: 3,
    ui: {
      control: "number",
      min: STEP_UP_NUMBERS.sendLimit.min,
      max: STEP_UP_NUMBERS.sendLimit.max,
      unit: "setting.unit.sends",
    },
    surfaces: ["console"],
  },
  // ACA-2707 wave 0: how long an operator recovery request waits before another operator may
  // approve it. Can only lengthen the wait: 24 hours is the default AND the floor (a stored value
  // under it, or one that can't be read, counts as 24; operator-recovery-rule.ts
  // `recoveryWaitHours`, whose RECOVERY_WAIT_HOURS_MIN / _MAX these two numbers equal).
  "identity.operatorRecovery.waitHours": {
    type: "integer",
    default: 24,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 24 && Number(v) <= 168
        ? null
        : "Choose a whole number of hours from 24 to 168",
    sensitivity: "public",
    i18n: {
      label: "setting.identity.operatorRecovery.waitHours",
      description: "setting.identity.operatorRecovery.waitHours.description",
    },
    keywords: ["operator", "recovery", "second factor", "wait", "lockout", "security"],
    page: "platform",
    group: "security",
    order: 4,
    ui: { control: "number", min: 24, max: 168, unit: "setting.unit.hours" },
    surfaces: ["console"],
  },
});
