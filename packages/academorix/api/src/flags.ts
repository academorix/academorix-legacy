/*
 * Module flags: which product modules an environment shows. A coded list, not a schema engine
 * (ADR "not built": no runtime schema/resource engine) — adding a module is one line here.
 *
 *   development  everything on (a local backend, so every screen can be worked on)
 *   staging      everything on (the full demo world, for testing; owner decision 2026-10-04),
 *                except a module marked `staging: false` (community: spec 055 review, 2026-11-11)
 *   production   the pilot set only
 *
 * `pilot: true` = on by default for an academy in production (the pilot set; open work in
 * REMAINING-TASKS.md). `pilot: false` is a default, not a removal: a Platform Operator turns the
 * module on for one academy with a tenant override (every module flag is tenant-overridable).
 * Off by default in production:
 *
 *   - globalIds, marketing: wait on an owner decision (data residency; consent-text review).
 *   - medicalRecords, safeguarding (+ raiseConcern), identityDocuments, wearables: owner decision
 *     P-2 (2026-11-10) — modules for pilot academies. AI, the other module P-2 keeps off, is the
 *     academy's own switch in `services/platform/ai` (off until the academy turns it on), so it
 *     has no flag here. Messaging and pickup stay on.
 *
 * A module switched off (here, by env or by the academy's config) is hidden from the nav, ⌘K and
 * the mobile app; a typed console link to it says it is switched off. Never demo data.
 *
 * Ops can flip a single module without a code change through the apps' env (`…_MODULES_ON`,
 * `…_MODULES_OFF`: comma lists of keys), e.g. when a backend agent lands a module early or a
 * launch-day fault means one must be pulled.
 *
 * Shared by the console (`VITE_APP_ENV`) and the mobile app (`EXPO_PUBLIC_APP_ENV`); each app
 * maps its own routes to these keys (they know their paths, this package does not).
 */

import { businessTypeOf, plansWithFeature, type FeatureKey } from "@academorix/domain";

export type AppEnv = "development" | "staging" | "production";

/** `production` / `staging` from an app's `…_APP_ENV`; anything else is `development`. */
export function resolveAppEnv(raw: string | undefined): AppEnv {
  const v = raw?.trim().toLowerCase();
  if (v === "production" || v === "prod") return "production";
  if (v === "staging" || v === "stage") return "staging";
  return "development";
}

/**
 * Staging and production never run on demo data: the http client refuses the fixture
 * fallback and an app built without a backend URL shows a configuration error instead.
 */
export const isStrictEnv = (env: AppEnv): boolean => env !== "development";

export interface ModuleFlag {
  label: string;
  /** On in staging / production. */
  pilot: boolean;
  /**
   * Default in staging (absent = on). `false` only for a module that must not run on staging's
   * shared data until its release gate is met (community, spec 055 review 2026-11-11).
   */
  staging?: boolean;
  /** Why it is off, or what flips it on (shown to nobody — for the next reader of this file). */
  note?: string;
}

export const MODULE_FLAGS = {
  // --- academy ----------------------------------------------------------------------
  structure: { label: "Organisations & branches", pilot: true },
  regions: { label: "Regions", pilot: true },
  seasons: { label: "Seasons", pilot: true },
  sports: { label: "Sports & terminology", pilot: true },
  facilities: { label: "Facilities & resources", pilot: true },
  bookings: { label: "Facility bookings", pilot: true },
  // --- people -----------------------------------------------------------------------
  athletes: { label: "Athletes", pilot: true },
  families: { label: "Families & guardians", pilot: true },
  staff: { label: "Staff", pilot: true },
  coaches: { label: "Coaches", pilot: true, note: "same source as staff." },
  globalIds: {
    label: "Global ID links",
    pilot: false,
    note: "person registry is off until the data-residency decision.",
  },
  documents: { label: "Documents & forms", pilot: true },
  identityDocuments: {
    label: "Identity documents",
    pilot: false,
    note: "passports, national / Emirates / GCC IDs and birth certificates on a person's documents (`IDENTITY_DOCUMENT_TYPES`); off for pilot academies (owner decision P-2). The rest of `documents` stays on.",
  },
  // --- teams ------------------------------------------------------------------------
  teams: { label: "Teams", pilot: true },
  rosters: { label: "Rosters", pilot: true },
  trials: { label: "Trials", pilot: true },
  enrollment: { label: "Enrolment & CRM", pilot: true },
  // --- schedule & attendance --------------------------------------------------------
  schedule: { label: "Schedule & matches", pilot: true },
  privateSessions: { label: "Private sessions", pilot: true },
  attendance: { label: "Attendance registers", pilot: true },
  attendanceAnalytics: { label: "Attendance analytics", pilot: true },
  // --- development ------------------------------------------------------------------
  goals: { label: "Goals & assessments", pilot: true },
  performance: { label: "Performance tests", pilot: true },
  pathways: { label: "Pathways & scouting", pilot: true },
  awards: { label: "Awards", pilot: true },
  wearables: {
    label: "Wearables (Footbar)",
    pilot: false,
    note: "off for pilot academies (owner decision P-2); an operator turns it on per academy.",
  },
  studio: { label: "Coach Studio", pilot: true },
  competition: { label: "Competition", pilot: true },
  // --- health & safety --------------------------------------------------------------
  medical: { label: "Medical status", pilot: true },
  medicalRecords: {
    label: "Medical profiles & clearances",
    pilot: false,
    note: "profiles, clearances and injury writes; the card and team status are `medical`. Off for pilot academies (owner decision P-2).",
  },
  incidents: { label: "Incidents & injuries", pilot: true },
  pickup: { label: "Safe pickup", pilot: true },
  safeguarding: {
    label: "Safeguarding cases",
    pilot: false,
    note: "off for pilot academies (owner decision P-2); an operator turns it on per academy.",
  },
  raiseConcern: {
    label: "Raise a concern",
    pilot: false,
    note: "keep on together with `safeguarding`: a concern raised while the case queue is off would land where no one can open it.",
  },
  credentials: {
    label: "Staff credentials",
    pilot: true,
    note: "the credential board; also backs check-in wristbands / QR (spec 056 2.8).",
  },
  consents: { label: "Consents", pilot: true },
  accessLog: { label: "Access log", pilot: true },
  emergency: { label: "Emergency alerts & roll call", pilot: true },
  // --- money ------------------------------------------------------------------------
  invoices: {
    label: "Invoices",
    pilot: true,
    note: "issue, record a transfer / cash payment, void and remind are all on http.",
  },
  payments: { label: "Orders, payments & refunds", pilot: true },
  memberships: { label: "Memberships", pilot: true },
  expenses: { label: "Expenses", pilot: true },
  payroll: { label: "Payroll", pilot: true },
  financeOps: { label: "Finance overview & commerce ops", pilot: true },
  // --- communication ----------------------------------------------------------------
  announcements: { label: "Announcements & delivery log", pilot: true },
  messages: { label: "Messaging threads", pilot: true },
  community: {
    label: "Academy community",
    pilot: false,
    staging: false,
    note: "spec 055: feed, stories, comments, reactions, live. User-generated content about children: off in production until the store answers, a named moderation process, the signed DPIA and the video-provider choice are done (decisions.md CD-9). The server refuses every call while it is off.",
  },
  marketing: {
    label: "Marketing",
    pilot: false,
    note: "spec 048 Phase 1 (+ SMS). On in staging/production once legal review of the consent text and the SMS sender registration are done.",
  },
  reports: { label: "Reports & exports", pilot: true },
  frontDesk: { label: "Front desk", pilot: true },
} as const satisfies Record<string, ModuleFlag>;

export type ModuleKey = keyof typeof MODULE_FLAGS;

/**
 * Owner decision P-2 (2026-11-10): the modules a pilot academy starts with switched off. Each is
 * `pilot: false` above; this list is what the decision names, so a change to either is a test
 * failure until both agree. AI is off by its own academy switch (`services/platform/ai`).
 */
export const PILOT_OFF_MODULES = [
  "identityDocuments",
  "wearables",
  "medicalRecords",
  "safeguarding",
  "raiseConcern",
] as const satisfies readonly ModuleKey[];

export const MODULE_KEYS = Object.keys(MODULE_FLAGS) as readonly ModuleKey[];

export const isModuleKey = (k: string): k is ModuleKey => k in MODULE_FLAGS;

/** `on` / `off` are comma lists of module keys from the app's env; unknown names are ignored. */
export interface ModuleOverrides {
  on?: string | undefined;
  off?: string | undefined;
}

const keysOf = (list: string | undefined): Set<ModuleKey> =>
  new Set(
    (list ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(isModuleKey),
  );

/** Whether a module is shown in this environment. `off` wins over `on`. */
export function moduleEnabled(
  key: ModuleKey,
  env: AppEnv,
  overrides: ModuleOverrides = {},
): boolean {
  if (keysOf(overrides.off).has(key)) return false;
  if (keysOf(overrides.on).has(key)) return true;
  return moduleDefault(key, env);
}

/** A module's default in an environment, before any override (one rule for every reader). */
export function moduleDefault(key: ModuleKey, env: AppEnv): boolean {
  if (env === "development") return true;
  const m: ModuleFlag = MODULE_FLAGS[key];
  return env === "staging" ? (m.staging ?? true) : m.pilot;
}

/**
 * A resolved predicate for one environment (parse the override lists once).
 *
 * `remote` (spec 042): the enabled module set from the Member Config, when the app has one —
 * the server's answer (catalogue default → operator overrides → plan) replaces the build-time
 * default. The env lists still win: `off` is the build's kill switch, `on` its escape hatch.
 */
export function moduleFlags(
  env: AppEnv,
  overrides: ModuleOverrides = {},
  remote?: () => ReadonlySet<string> | null,
): (key: ModuleKey) => boolean {
  const on = keysOf(overrides.on);
  const off = keysOf(overrides.off);
  return (key) => {
    if (off.has(key)) return false;
    if (on.has(key)) return true;
    const live = remote?.() ?? null;
    if (live) return live.has(key);
    return moduleDefault(key, env);
  };
}

// ── Flag catalogue (spec 042 remote-config) ─────────────────────────────────────────────────
/*
 * Every flag a client reads, in code: its type, its default per environment, whether a Platform
 * Operator may override it per tenant / per user, and (for entitlements) which plans include it.
 * The server (`services/platform/config`) imports this same object, refuses an override for a key that is
 * not here, and layers stored overrides over these defaults with `layerFlags`:
 *
 *   catalogue default (env) → global override → tenant override → user override
 *
 * Module flags are generated from MODULE_FLAGS (development: on, staging: `staging ?? true`,
 * production: `pilot`);
 * capability flags are declared below. A screen that names a key outside the catalogue does not
 * compile (`FlagKey`). This is configuration, not experiments: experiments stay in PostHog.
 *
 * Transitional storage: 049 settings-framework turns each key into the setting
 * `modules.<key>` / `capabilities.<key>` and moves the stored overrides into its own tables;
 * `layerFlags` stays the resolution order.
 */

export type FlagType = "boolean" | "string" | "number";
export type FlagScalar = boolean | string | number;
type ScalarOf<T extends FlagType> = T extends "boolean"
  ? boolean
  : T extends "number"
    ? number
    : string;

/** A plan id as tenancy reports it (`starter` | `pro` | `business` | `enterprise`). */
export type FlagPlanId = "starter" | "pro" | "business" | "enterprise";

export interface FlagDefinition<T extends FlagType = FlagType> {
  label: string;
  kind: "module" | "capability";
  type: T;
  default: Readonly<Record<AppEnv, ScalarOf<T>>>;
  /** A Platform Operator may set a value for one academy. */
  tenantOverridable: boolean;
  /** A Platform Operator may set a value for one user. */
  userOverridable: boolean;
  /**
   * The plans that include it (an entitlement). Absent = every plan, and academies without a
   * plan record (sales-provisioned). Listing plans here is how a capability becomes gated.
   */
  plans?: readonly FlagPlanId[];
  /**
   * For a text flag that is really a value (a model id, a number, a list): the shape an override
   * must have. config refuses anything else with a field error (`flagValueProblem`), so a typo
   * can't reach the code that reads the flag. Absent = any text.
   */
  format?: FlagFormat;
  note?: string;
}

/** The shape of a text flag's value (see `FlagDefinition.format`). */
export type FlagFormat =
  /** An id matching an allow-list pattern (a provider's model id). `allowEmpty`: "" = unset. */
  | { kind: "pattern"; pattern: string; example: string; allowEmpty?: boolean }
  /** A whole number written as text, inside the bounds. */
  | { kind: "integer"; min: number; max: number }
  /** One of a few words. */
  | { kind: "enum"; values: readonly string[] }
  /** A comma list of plain public hostnames ("" = none), at most `max`. */
  | { kind: "domains"; max: number };

/** Model ids on the Claude API: `claude-…`, lower case, digits, dots and dashes. */
export const ANTHROPIC_MODEL_ID = "^claude-[a-z0-9]+(?:[.-][a-z0-9]+){0,11}$";
/** Model ids on Bedrock: an optional geography prefix, `anthropic.claude-…`, an optional `:n`. */
export const BEDROCK_MODEL_ID =
  "^(?:(?:eu|us|apac|me|global)\\.)?anthropic\\.claude-[a-z0-9]+(?:[.-][a-z0-9]+){0,11}(?::[0-9]+)?$";

const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const PRIVATE_TLDS = [
  "localhost",
  "local",
  "internal",
  "localdomain",
  "lan",
  "home",
  "corp",
  "test",
];

/** A plain public hostname, lower case: two or more labels, no scheme, path, port or IP. */
export function isPlainPublicHostname(host: string): boolean {
  if (!host || host.length > 253 || host !== host.toLowerCase()) return false;
  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((l) => HOST_LABEL.test(l))) return false;
  const tld = labels.at(-1)!;
  return !/^\d+$/.test(tld) && !PRIVATE_TLDS.includes(tld);
}

/**
 * Why `value` does not fit a flag's `format`, as a sentence for the field, or null when it fits
 * (also null for a flag without a format, a removal, or a non-text value — the type check is
 * `overrideRefusal`'s). Pure, shared by config (which refuses) and the Ops app (which says why
 * before sending).
 */
export function flagValueProblem(def: FlagDefinition, value: unknown): string | null {
  const f = def.format;
  if (!f || typeof value !== "string") return null;
  const v = value.trim();
  if (v !== value) return "remove the spaces around the value";
  switch (f.kind) {
    case "pattern":
      if (v === "") return f.allowEmpty ? null : `enter a value such as ${f.example}`;
      return v.length <= 120 && new RegExp(f.pattern).test(v)
        ? null
        : `not a recognised id; it looks like ${f.example}`;
    case "integer":
      return /^[0-9]{1,9}$/.test(v) && Number(v) >= f.min && Number(v) <= f.max
        ? null
        : `enter a whole number from ${f.min} to ${f.max}`;
    case "enum":
      return f.values.includes(v) ? null : `must be one of: ${f.values.join(", ")}`;
    case "domains": {
      if (v === "") return null;
      const hosts = v.split(",").map((h) => h.trim());
      const bad = hosts.find((h) => !isPlainPublicHostname(h));
      if (bad !== undefined)
        return `"${bad.slice(0, 60)}" is not a plain domain; write names like example.com, separated by commas`;
      if (new Set(hosts).size !== hosts.length) return "a domain is listed twice";
      return hosts.length <= f.max ? null : `at most ${f.max} domains`;
    }
  }
}

export type FlagCatalogue = Readonly<Record<string, FlagDefinition>>;

type ModuleFlagDefinitions = { readonly [K in ModuleKey]: FlagDefinition<"boolean"> };

const MODULE_FLAG_DEFINITIONS = Object.fromEntries(
  MODULE_KEYS.map((k) => {
    const m: ModuleFlag = MODULE_FLAGS[k];
    const def: FlagDefinition<"boolean"> = {
      label: m.label,
      kind: "module",
      type: "boolean",
      default: { development: true, staging: m.staging ?? true, production: m.pilot },
      tenantOverridable: true,
      userOverridable: false,
      ...(m.note ? { note: m.note } : {}),
    };
    return [k, def];
  }),
) as ModuleFlagDefinitions;

/** Capabilities that are not a whole module. */
export const CAPABILITY_FLAGS = {
  /**
   * The academy's own logo and colours on its console, app and emails (spec 043). Owner
   * decision 2026-10-04: on every plan. The plans come from the plan catalogue's features
   * (`ACADEMY_PLANS` in @academorix/domain, row 20.40), so the two cannot drift.
   */
  academyBranding: {
    label: "Academy branding",
    kind: "capability",
    type: "boolean",
    plans: plansWithFeature("academyBranding"),
    default: { development: true, staging: true, production: true },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * SVG academy logos (backlog V10). With it on, the logo slots accept an SVG; the files service
   * stores a sanitised copy (never the bytes sent) and PNG copies for favicons, app icons and
   * email. OFF everywhere, development included: the sanitiser needs an independent security
   * review first (`services/platform/files/README.md`, "SVG logos"). A Platform Operator can then
   * turn it on for one academy or for all. With it off an SVG is refused exactly as before.
   */
  "branding.svgLogo": {
    label: "SVG academy logos",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Early-access previews for a pilot academy or one user (support turns it on without a
   * release). Off by default everywhere; a screen behind it still relies on the API to allow
   * each action.
   */
  earlyAccess: {
    label: "Early-access previews",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: true,
  },
  /**
   * Support chat in the mobile app (spec 046, criterion 6.10): a platform switch, off
   * everywhere. With it on, the Messenger may load for Guardians only, after the Guardian's
   * consent is recorded (`apps/mobile/lib/support-chat.ts`). Operators flip it globally.
   */
  "support.chat.mobile": {
    label: "Support chat in the app",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Live Boards (spec 047 Phase 2): Coach Studio boards co-edited over `/studio/sync`. On in
   * development, off in staging / production until the realtime path is proven; a Platform
   * Operator can turn it on for a pilot academy. With it off, boards open single-editor.
   */
  "collaboration.liveBoards": {
    label: "Live Boards (co-editing)",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Studio props (row 12.25): the Props tab in a Coach Studio board, which makes a prop (kit,
   * ball, cones, trophy) from a picture of an object. Only the local fake provider exists, so it
   * is on in development and off in staging / production until the owner picks an image-to-3D
   * provider; a Platform Operator can turn it on for one academy. With it off the tab is hidden.
   */
  "studio.props": {
    label: "Coach Studio props",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Take payment in the mobile Desk tab (row 15.50, spec 054 wave 2): record a cash or
   * card-terminal payment against an invoice, or start a product order, from the staff app. Money
   * moves, so it is on in development and off in staging / production until the desk flow is
   * signed off on a device; a Platform Operator can turn it on for one academy. The server still
   * decides every payment (`payments.record_desk`, the cashier's open till).
   */
  "frontDesk.mobilePayments": {
    label: "Front desk: take payment in the app",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Refundable deposits on facility hires (row 2.34): a priced space may carry a deposit that is
   * charged with the hire's order and later refunded to the hirer's wallet or kept. Money moves,
   * so it is on in development and off in staging / production until the owner signs the flow
   * off; a Platform Operator can turn it on for one academy. With it off no hire carries a
   * deposit (the server ignores a space's deposit) and the deposit field is hidden.
   */
  "facilities.hireDeposits": {
    label: "Facility hires: refundable deposits",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Walkthrough stories (spec 053): the first-visit tour dialog, the page-title info button and
   * Preferences → Tours. Off in production until the en / ar / ru copy is reviewed (O8).
   */
  walkthroughs: {
    label: "Walkthrough stories",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Platform-wide kill switch for Academorix AI (docs/AI.md §2.12, AI phase 0): with it off, the
   * engine (`services/platform/ai`) refuses every call before any provider is contacted, for
   * every academy, whatever its own Settings → AI switch says. Off by default in staging and
   * production (owner rule 2026-11-12: AI is for US-region academies only, and every academy is
   * UAE at launch), which covers `staging-aws`, `prod-aws` and previews too: the server picks the
   * catalogue environment by Encore environment type (`flagEnvFor`, `selectEnvName`). On only in
   * development (local, `encore test`). Turning it on is an explicit Platform Operator action: a
   * global override (operator app → Flags, `PUT /support/operator/flags` → config
   * `setFlagOverride`; operator with a second factor, reason required, audited), no deploy.
   * An academy cannot override it (its own switch is `ai_settings.enabled`).
   */
  "ai.engine": {
    label: "Academorix AI (platform)",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The model id Academorix AI calls on Amazon Bedrock (the Anthropic Messages API on
   * `bedrock-runtime`), read per call so a Platform Operator can switch it without a deploy when
   * an account cannot call the default. Global only. Must be a model that endpoint serves.
   */
  "ai.bedrock.model": {
    label: "Academorix AI: Bedrock model id",
    kind: "capability",
    type: "string",
    default: {
      development: "eu.anthropic.claude-sonnet-5-5",
      staging: "eu.anthropic.claude-sonnet-5-5",
      production: "eu.anthropic.claude-sonnet-5-5",
    },
    format: {
      kind: "pattern",
      pattern: BEDROCK_MODEL_ID,
      example: "eu.anthropic.claude-sonnet-5-5",
    },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Where Claude API inference runs (`inference_geo`). Owner decision 2026-11-11: Academorix is
   * UAE-based and the US is the accepted location outside the UAE, so "us" (priced at 1.1x the
   * standard rate). The only other value the API offers is "global" (any geography). Global only.
   */
  "ai.anthropic.inferenceGeo": {
    label: "Academorix AI: Claude API inference location (us | global)",
    kind: "capability",
    type: "string",
    default: { development: "us", staging: "us", production: "us" },
    format: { kind: "enum", values: ["us", "global"] },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The operator's acknowledgement that the AI assessment (DPIA) was revised for inference in any
   * geography. `ai.anthropic.inferenceGeo` may be set to "global" only while this is on, and ai
   * runs "global" only while both say so (DPIA condition 2: a change of location needs the
   * assessment revised first). Global only; off everywhere.
   */
  "ai.anthropic.globalAssessed": {
    label: "Academorix AI: assessment revised for global inference",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /** The model id on the Claude API (Anthropic): the launch provider (owner decision 2026-11-11). */
  "ai.anthropic.model": {
    label: "Academorix AI: Anthropic API model id",
    kind: "capability",
    type: "string",
    default: {
      development: "claude-sonnet-5-5",
      staging: "claude-sonnet-5-5",
      production: "claude-sonnet-5-5",
    },
    format: { kind: "pattern", pattern: ANTHROPIC_MODEL_ID, example: "claude-sonnet-5-5" },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The assistant's tool-calling agent (docs/plans/ai-assistant-phases-2026-11-11.md, item 1): the
   * console / mobile chat answers through read tools as the caller, the question picker
   * (`ask_user`), answer blocks and approved writes, over chat protocol v2. Off: the chat keeps
   * its single-answer path (v1). Tenant-overridable so an operator can pilot one academy.
   */
  "ai.agent": {
    label: "Academorix AI: assistant agent (tools, questions, answer blocks)",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * The most tokens (input + output, every step) one assistant question may use (ai.step's
   * question budget, C17). A number as text; invalid or unset means 60000. Global only.
   */
  "ai.agent.turnTokenCap": {
    label: "Academorix AI: tokens per assistant question",
    kind: "capability",
    type: "string",
    default: { development: "60000", staging: "60000", production: "60000" },
    format: { kind: "integer", min: 1_000, max: 1_000_000 },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The agent's write tools (book a session, cancel a booking): each needs the person's press on
   * a server-built approval card (single-use token, 15 minutes). Off: the agent only reads.
   */
  "ai.agent.writeTools": {
    label: "Academorix AI: assistant actions with approval",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Saved assistant conversations (docs/plans/ai-assistant-phases-2026-11-11.md, item 6): the
   * chat agent (protocol v2) keeps each conversation as the person's own thread (question,
   * checked answer, blocks, the question picker's asks and answers), 90 days after its last
   * message; the console / mobile list them ("+ New chat", rename, delete). Off: nothing is
   * stored, the thread list is empty and the chat keeps its history on the client as before.
   */
  "ai.threads": {
    label: "Academorix AI: saved conversations",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Help answers (docs/plans/ai-assistant-phases-2026-11-11.md item 7): a how-to question to the
   * assistant agent carries the public in-product help (en / ar / ru) as a reference block the
   * engine marks for the prompt cache. Off: nothing is added. Tenant-overridable for a pilot.
   */
  "ai.helpDocs": {
    label: "Academorix AI: answers from the help",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Scheduled AI workflows (docs/plans/ai-assistant-phases-2026-11-11.md item 9): the coach
   * morning brief (04:00 UTC) for staff who opted in. Off: nothing is read and no model is called
   * for the academy; opting in is refused. Needs the security review of identity's member
   * AuthData (C10) before it is turned on anywhere.
   */
  "ai.workflows.coachBrief": {
    label: "Academorix AI: coach morning brief",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * The family weekly summary (Sundays 15:00 UTC) for guardians who opted in: AI-consented
   * children only; the push never names a child. Off: nothing runs. Same review as above.
   */
  "ai.workflows.familyWeekly": {
    label: "Academorix AI: family weekly summary",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Model routing (docs/plans/ai-assistant-phases-2026-11-11.md item 8): short tasks a product
   * marks `tier: "small"` (a saved conversation's title) run on the small model below. Off: every
   * call runs on the main model exactly as before, and the assistant makes no title call at all.
   * Global only.
   */
  "ai.routing.smallModel": {
    label: "Academorix AI: small model for short tasks",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The Claude API model id for the small tier (used only while `ai.routing.smallModel` is on).
   * Haiku-class models take no server-side fallback, so a refusal there is final and every
   * small task keeps a non-AI default. Global only.
   */
  "ai.anthropic.smallModel": {
    label: "Academorix AI: Anthropic API small model id",
    kind: "capability",
    type: "string",
    default: {
      development: "claude-haiku-5-5",
      staging: "claude-haiku-5-5",
      production: "claude-haiku-5-5",
    },
    format: {
      kind: "pattern",
      pattern: ANTHROPIC_MODEL_ID,
      example: "claude-haiku-5-5",
      allowEmpty: true,
    },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The Bedrock model id for the small tier; empty = the main model (set it only once the small
   * model is confirmed on the EU profile). Global only.
   */
  "ai.bedrock.smallModel": {
    label: "Academorix AI: Bedrock small model id",
    kind: "capability",
    type: "string",
    default: { development: "", staging: "", production: "" },
    format: {
      kind: "pattern",
      pattern: BEDROCK_MODEL_ID,
      example: "eu.anthropic.claude-haiku-5-5",
      allowEmpty: true,
    },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Prompt caching on the assistant's model steps (item 8): the engine marks the stable prefix
   * (tool definitions, instructions, the help block, the conversation so far) for the provider's
   * cache; cache reads count at a tenth in a question's token budget. Off: nothing is marked and
   * the request bytes are exactly as before. Global only.
   */
  "ai.promptCaching": {
    label: "Academorix AI: prompt caching",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Web search in the assistant (docs/plans/ai-assistant-phases-2026-11-11.md item 11): a person
   * can ask a question "on the web". That question runs in the no-record mode: only the question
   * goes to the model (no academy records, no earlier messages, no tools that read or change
   * anything), the Claude API's web search / fetch open only the domains below, and the answer
   * shows its sources. Off: the web choice is ignored (the question is answered as usual) and the
   * engine refuses a web step. Tenant-overridable for a pilot. Claude API only (not Bedrock).
   */
  "ai.webSearch": {
    label: "Academorix AI: web search (no academy records)",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * The public domains web search may open, a comma list ("fifa.com, uefa.com"). Empty = web
   * search stays off even with `ai.webSearch` on. Plain hostnames only (no scheme, path, IP or
   * localhost; anything else is ignored), at most 20. Global only.
   */
  "ai.webSearch.allowedDomains": {
    label: "Academorix AI: web search domains (comma list)",
    kind: "capability",
    type: "string",
    default: { development: "", staging: "", production: "" },
    format: { kind: "domains", max: 20 },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Coach Studio proposals from the assistant (docs/plans/ai-assistant-phases-2026-11-11.md item
   * 13): a coach can ask the assistant to change a board; it finds the board (`my_boards`, as the
   * coach) and answers with an "Open in Coach Studio" action carrying the instruction. The editor
   * then runs the existing Studio AI proposal on the board on screen, and the coach applies or
   * rejects it there. The assistant never calls the proposal endpoint and nothing auto-applies.
   * Off: no `my_boards` tool, no studio action, no instruction line (answers as before).
   * Tenant-overridable for a pilot.
   */
  "ai.studio.agent": {
    label: "Academorix AI: Coach Studio proposals from the assistant",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Brand import from the academy's public website (docs/plans/ai-assistant-phases-2026-11-11.md
   * item 12): `POST /tenancy/branding/import-preview` asks context.dev (formerly Brand.dev) for the
   * site's public brand and answers a proposal that nothing saves. Off everywhere: the endpoint
   * answers `not_found` and nothing is sent to the provider. Not live until the owner signs the
   * DPIA in `docs/policies/dpia-brand-import-context-dev.md` and sets `ContextDevApiKey`. Global only.
   */
  "branding.import.contextDev": {
    label: "Branding: import from the academy's website (context.dev)",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Amazon Bedrock as an AI provider. Owner decision 2026-11-11: Academorix AI launches on the
   * Claude API (Anthropic), because Claude on Bedrock is not available to the owner's AWS
   * accounts. Off everywhere: Settings → AI lists the Claude API only, saving "bedrock" is
   * refused, and an academy stored as "bedrock" runs on the Claude API. A Platform Operator turns
   * it on globally. Academies can't override it.
   */
  "ai.provider.bedrock": {
    label: "Academorix AI: Amazon Bedrock provider",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Per-provider kill switch for identity verification (backlog 17.7, ADR 0012 §10): with it off,
   * no new Didit session starts (results of sessions already started still land through the
   * webhook). Off in production until the pilot launch gate passes; a Platform Operator flips it
   * globally, without a deploy. One key per provider (`verification.provider.<key>`).
   */
  "verification.provider.didit": {
    label: "Identity verification: Didit",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Academy KYB before Academorix Pay (row 17.6, decision D4): with it on, a new Stripe connected
   * account is created only once the academy's business check is verified (an account started
   * earlier keeps onboarding). On in staging; off in development (no Didit) and in production
   * until the KYB launch gate (17.7) passes — a Platform Operator flips it globally. An academy
   * can never switch it off for itself.
   */
  "pay.requireBusinessVerification": {
    label: "Academorix Pay: require a verified business",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The academy Website editor (plan sites-builder-2026-11-12): the full-screen editor, the v2
   * site document (`PUT /marketing/site` with a v2 draft) and its preview. Off in staging and
   * production until the editor is signed off; a Platform Operator turns it on for one academy.
   * With it off, Settings → Website and Settings → Branding behave exactly as before.
   */
  "sites.builder": {
    label: "Website editor",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * The redesigned academy website renderer (plan sites-builder-2026-11-12, Stage 1). Read when
   * the academy publishes: the publish records which renderer the live copy uses, because the
   * public site has no signed-in caller to read flags with. Off in staging and production; a
   * Platform Operator turns it on for one academy, and it takes effect at its next publish. A
   * site saved by the Website editor (v2) always uses the new renderer.
   */
  "sites.renderer": {
    label: "Website: new design",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Website co-editing (plan sites-builder-2026-11-12 §18, Stage 3b): several members edit one
   * shared live draft of the website at once (`/website/sync`, a Yjs document stored by
   * marketing), instead of the Website editor's autosave with its version guard. Needs
   * `sites.builder` too; both are checked on the server. Off everywhere until the owner signs it
   * off; a Platform Operator turns it on for one academy. With it off the Website editor behaves
   * exactly as in 3a.
   */
  "sites.coedit": {
    label: "Website: edit together",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
} as const satisfies Record<string, FlagDefinition>;

export const FLAG_CATALOGUE: ModuleFlagDefinitions & typeof CAPABILITY_FLAGS = {
  ...MODULE_FLAG_DEFINITIONS,
  ...CAPABILITY_FLAGS,
};

export type FlagKey = keyof typeof FLAG_CATALOGUE;
export const FLAG_KEYS = Object.keys(FLAG_CATALOGUE) as readonly FlagKey[];
export const isFlagKey = (k: string): k is FlagKey => Object.hasOwn(FLAG_CATALOGUE, k);

/** The value type of one flag: `FlagValue<"studio">` is `boolean`. */
export type FlagValue<K extends FlagKey> = ScalarOf<(typeof FLAG_CATALOGUE)[K]["type"]>;
export type FlagValues = { [K in FlagKey]: FlagValue<K> };

export type FlagLayer = "global" | "tenant" | "user";
export type OverrideMap = Readonly<Record<string, unknown>>;

const fits = (def: FlagDefinition, v: unknown): v is FlagScalar =>
  typeof v === def.type && (def.type !== "number" || Number.isFinite(v));

/**
 * Effective flags: the catalogue default for `env`, then the global override, then the tenant
 * override (only where the key is tenant-overridable), then the user override (only where
 * user-overridable). A stored value of the wrong type is skipped (never coerced), and a key the
 * catalogue doesn't know is ignored. Pure: the same inputs always give the same map.
 */
export function layerFlags<C extends FlagCatalogue>(
  catalogue: C,
  env: AppEnv,
  layers: { global?: OverrideMap; tenant?: OverrideMap; user?: OverrideMap } = {},
): Record<keyof C & string, FlagScalar> {
  const out: Record<string, FlagScalar> = {};
  for (const key of Object.keys(catalogue)) {
    const def = catalogue[key]!;
    let v: FlagScalar = def.default[env];
    const g = layers.global?.[key];
    if (g !== undefined && fits(def, g)) v = g;
    const t = layers.tenant?.[key];
    if (def.tenantOverridable && t !== undefined && fits(def, t)) v = t;
    const u = layers.user?.[key];
    if (def.userOverridable && u !== undefined && fits(def, u)) v = u;
    out[key] = v;
  }
  return out as Record<keyof C & string, FlagScalar>;
}

/** The catalogue defaults for an environment (no overrides). */
export const defaultFlags = (env: AppEnv): FlagValues =>
  layerFlags(FLAG_CATALOGUE, env) as FlagValues;

/**
 * Why an override write is refused, or null when it may be stored: the key must be in the
 * catalogue, the layer must be permitted for it, and the value must have the flag's type
 * (`null` deletes an override and always fits).
 */
export function overrideRefusal(
  catalogue: FlagCatalogue,
  key: string,
  layer: FlagLayer,
  value: unknown,
): "unknown_key" | "not_overridable" | "wrong_type" | null {
  if (!Object.hasOwn(catalogue, key)) return "unknown_key";
  const def = catalogue[key]!;
  if (layer === "tenant" && !def.tenantOverridable) return "not_overridable";
  if (layer === "user" && !def.userOverridable) return "not_overridable";
  if (value !== null && !fits(def, value)) return "wrong_type";
  return null;
}

/** Whether a plan includes a flag (null plan = sales-provisioned: everything included). */
export function planIncludes(def: FlagDefinition, plan: string | null): boolean {
  if (!def.plans || plan === null) return true;
  return (def.plans as readonly string[]).includes(plan);
}

/** The module keys a plan allows (Plan Entitlements). */
export function planModules(
  plan: string | null,
  catalogue: FlagCatalogue = FLAG_CATALOGUE,
): string[] {
  return Object.keys(catalogue).filter((k) => {
    const def = catalogue[k]!;
    return def.kind === "module" && planIncludes(def, plan);
  });
}

/** The capability keys a plan includes (entitlements such as `academyBranding`). */
export function planCapabilities(
  plan: string | null,
  catalogue: FlagCatalogue = FLAG_CATALOGUE,
): string[] {
  return Object.keys(catalogue).filter((k) => {
    const def = catalogue[k]!;
    return def.kind === "capability" && planIncludes(def, plan);
  });
}

/**
 * Enabled keys: allowed by the plan AND switched on by the effective flags (Property 3).
 * Order follows `allowed`.
 */
export function enabledModules(
  allowed: readonly string[],
  flags: Readonly<Record<string, unknown>>,
): string[] {
  return allowed.filter((k) => flags[k] === true);
}

/**
 * The modules a business-type feature governs (decision D-1: the type drives features). A
 * module no feature lists (structure, athletes, schedule …) is core to every type. Facilities
 * and AI are opt-in flags for every type, so they are not type-gated here.
 */
export const FEATURE_MODULES: Readonly<Partial<Record<FeatureKey, readonly ModuleKey[]>>> = {
  matches: ["competition"],
  competitions: ["competition"],
  progress: ["goals", "performance", "pathways", "awards"],
  medical: ["medical", "medicalRecords"],
  safeguarding: ["safeguarding", "raiseConcern"],
  reception: ["frontDesk"],
};

/**
 * `allowed` minus the modules the academy's business type leaves out (a gym has no
 * competition). An explicit academy-level override of `true` still wins: the type is only the
 * default (owner decisions 2026-10-18). Order follows `allowed`.
 */
export function businessTypeModules(
  businessType: string,
  allowed: readonly string[],
  tenantOverrides: Readonly<Record<string, unknown>> = {},
): string[] {
  const on = new Set<string>(
    businessTypeOf(businessType).features.flatMap((f) => FEATURE_MODULES[f] ?? []),
  );
  const gated = new Set<string>(Object.values(FEATURE_MODULES).flat());
  return allowed.filter((k) => !gated.has(k) || on.has(k) || tenantOverrides[k] === true);
}
