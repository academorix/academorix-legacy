/*
 * Module flags: which product modules an environment shows. A coded list, not a schema engine
 * (ADR "not built": no runtime schema/resource engine) — adding a module is one line here.
 *
 *   development  everything on (a local backend, so every screen can be worked on)
 *   staging      everything on (the full demo world, for testing; owner decision 2026-10-04),
 *                except a module marked `staging: false` (globalIds: the person registry is
 *                not set up; wearables: Footbar is configured, off until an operator turns it
 *                on; mediaday: built and kept switched off until its privacy assessment is
 *                signed)
 *   production   every module but those in `PILOT_OFF_MODULES`
 *
 * `pilot: true` = on by default for an academy in production. `pilot: false` is a default, not a
 * removal: a Platform Operator turns the module on for one academy with a tenant override. Every
 * module is gated on the server (CTO ruling D2 (a), ACA-2630, 28 Nov 2026, checked per endpoint by
 * packages/academorix/cli/src/core/scripts/check/module-gates.script.mjs); a core module (the athlete record, registers, pickup...) and a
 * module without endpoints of its own are marked `tenantOverridable: false`: they are switched for
 * every academy at once, never for one. The academy's business type leaves some
 * modules out (FEATURE_MODULES); an operator adds one back for one academy in tenancy ("modules
 * added to this type"), never with a flag override, and the server refuses by the same rule. Owner decision 2026-11-14 ("everything in launch scope")
 * switched on identityDocuments, medicalRecords, safeguarding, raiseConcern and marketing; owner
 * decision D2 (2026-11-21, ACA-2011) then cut the Oryx pilot back, and the owner's "all on now"
 * (2026-11-28, FIG-88) switched the seventeen D2 modules back on: messages, payments, financeOps,
 * expenses, payroll, bookings, privateSessions, goals, performance, pathways, awards, studio,
 * competition, trials, enrollment, marketing and identityDocuments (config migration 3 also
 * stores them as global overrides, so the decision is in the override history). The CTO's ruling
 * of 2026-12-02 (FIG-88, the owner's "all features ON" for 14 Dec) switched workforce on in
 * production too (its service, the console's /workforce pages and the staff app's clock and work
 * phone are built). Still off in production: community (waits for the owner's signature),
 * globalIds (the person registry is not set up), wearables (Footbar is configured, off until an
 * operator turns it on), mediaday (AI portraits of children: waits for its privacy assessment)
 * and showcase (new pictures of children: waits for its video renderer and DPIA addendum). Staging
 * stays on for all but globalIds, wearables and mediaday so testers still see them. What still
 * protects each module is code, not this default: restrictive RLS and the DSL rota for
 * safeguarding cases, the medical read rules, the community's moderation-contact and
 * safeguarding-lead readiness gate, marketing's consent ledger, the AI academy switch (off until
 * the academy turns it on, `services/platform/ai`).
 *
 * A module switched off (here, by env or by the academy's config) is hidden from the nav, ⌘K and
 * the mobile app; a typed console link to it says it is switched off. Never demo data.
 *
 * Installed by default (ACA-2564): every module here is installed and listed for every academy
 * (Settings > Modules), whatever its flag. The flag is the module's switch, and a module is active
 * only when the switch is on AND every requirement that blocks it is met (`MODULE_REQUIREMENTS` in
 * ./module-install.ts, read from the Requirements centre). A switched-on module that still owes a
 * requirement reads "Installed, needs setup"; one waiting for Academorix's own part (a signed
 * privacy assessment, an engine not wired yet) reads "Coming". The defaults below do not change:
 * a module off in production stays off until its platform part is done and an operator switches it
 * on, and the server keeps enforcing every gate.
 *
 * Ops can flip a single module without a code change through the apps' env (`…_MODULES_ON`,
 * `…_MODULES_OFF`: comma lists of keys), e.g. when a backend agent lands a module early or a
 * launch-day fault means one must be pulled.
 *
 * Shared by the console (`VITE_APP_ENV`) and the mobile app (`EXPO_PUBLIC_APP_ENV`); each app
 * maps its own routes to these keys (they know their paths, this package does not).
 */

import { businessTypeOf, plansWithFeature, type FeatureKey } from "@academorix/domain";

import {
  BEDROCK_MODEL_ID,
  BEDROCK_REGIONS,
  MODEL_TIER_ALLOW,
  MODEL_TIER_DEFAULT,
  MODEL_TIER_FLAG,
  MODEL_TIERS,
  type ModelTier,
} from "./platform/bedrock-offers";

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
  /**
   * Whether a Platform Operator may set it for one academy (absent = yes). `false` for a `core` row
   * and a `none` row in flags.gates.ts (CTO ruling D2 (a), ACA-2630): switched for every academy at
   * once, never for one. The shared server gate never refuses a `core` row (CTO ruling 30 Nov, 22d
   * round 3, services/platform/service-kit/flag-answer.ts). No module takes a user override.
   */
  tenantOverridable?: boolean;
  /** Why it is off, or what flips it on (shown to nobody — for the next reader of this file). */
  note?: string;
}

export const MODULE_FLAGS = {
  // --- academy ----------------------------------------------------------------------
  structure: { label: "Organisations & branches", pilot: true, tenantOverridable: false },
  regions: { label: "Regions", pilot: true, tenantOverridable: false },
  seasons: { label: "Seasons", pilot: true, tenantOverridable: false },
  sports: { label: "Sports & terminology", pilot: true, tenantOverridable: false },
  facilities: { label: "Facilities & resources", pilot: true, tenantOverridable: false },
  bookings: {
    label: "Facility bookings",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  // --- people -----------------------------------------------------------------------
  athletes: { label: "Athletes", pilot: true, tenantOverridable: false },
  families: { label: "Families & guardians", pilot: true, tenantOverridable: false },
  staff: { label: "Staff", pilot: true, tenantOverridable: false },
  coaches: {
    label: "Coaches",
    pilot: true,
    note: "same source as staff.",
    tenantOverridable: false,
  },
  globalIds: {
    label: "Global ID links",
    pilot: false,
    staging: false,
    note: "off in staging and production: the person registry is not enabled (`PERSON_REGISTRY_ENABLED` is false in services/platform/service-kit/env-config.ts), so every call answers failed_precondition. An operator can still turn it on for one academy once the registry is.",
  },
  documents: { label: "Documents & forms", pilot: true, tenantOverridable: false },
  identityDocuments: {
    label: "Identity documents",
    pilot: true,
    note: "passports, national / Emirates / GCC IDs and birth certificates on a person's documents (`IDENTITY_DOCUMENT_TYPES`); every read masked to the last 4. On in production again (owner decision 28 Nov 2026, all on, FIG-88), after D2 (ACA-2011, 21 Nov 2026) had cut it from the Oryx pilot; an operator can still turn it off per academy.",
  },
  // --- teams ------------------------------------------------------------------------
  teams: { label: "Teams", pilot: true, tenantOverridable: false },
  rosters: { label: "Rosters", pilot: true, tenantOverridable: false },
  trials: {
    label: "Trials",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  enrollment: {
    label: "Enrolment & CRM",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  // --- schedule & attendance --------------------------------------------------------
  schedule: { label: "Schedule & matches", pilot: true, tenantOverridable: false },
  privateSessions: {
    label: "Private sessions",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  attendance: { label: "Attendance registers", pilot: true, tenantOverridable: false },
  attendanceAnalytics: { label: "Attendance analytics", pilot: true, tenantOverridable: false },
  // --- development ------------------------------------------------------------------
  goals: {
    label: "Goals & assessments",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  performance: {
    label: "Performance tests",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  pathways: {
    label: "Pathways & scouting",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  awards: {
    label: "Awards",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  wearables: {
    label: "Wearables (Footbar)",
    pilot: false,
    staging: false,
    note: "off in staging and production by default: the Footbar apps are registered (client ids in services/platform/service-kit/env-config.ts; production app 1305 since 28 Nov 2026), so this flag is what keeps connect closed. An operator can turn it on for one academy.",
  },
  studio: {
    label: "Coach Studio",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  competition: {
    label: "Competition",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  // --- health & safety --------------------------------------------------------------
  medical: {
    label: "Medical status",
    pilot: true,
    tenantOverridable: false,
    note: "the card and team status. A business type without the medical feature leaves it out unless an operator adds it to the type for the academy (tenancy); the server refuses it by type (TYPE_GATED_MODULES).",
  },
  medicalRecords: {
    label: "Medical profiles & clearances",
    pilot: true,
    tenantOverridable: false,
    note: "profiles, clearances and injury writes; the card and team status are `medical`. On from launch (owner decision 2026-11-14); restricted `medical.profile.read` still decides who reads. Refused by business type like `medical`.",
  },
  incidents: { label: "Incidents & injuries", pilot: true, tenantOverridable: false },
  pickup: { label: "Safe pickup", pilot: true, tenantOverridable: false },
  safeguarding: {
    label: "Safeguarding cases",
    pilot: true,
    tenantOverridable: false,
    note: "on from launch (owner decision 2026-11-14); cases stay DSL-rota only (restrictive RLS). No business type hides it (NEVER_TYPE_HIDDEN).",
  },
  raiseConcern: {
    label: "Raise a concern",
    pilot: true,
    tenantOverridable: false,
    note: "keep on together with `safeguarding`: a concern raised while the case queue is off would land where no one can open it.",
  },
  credentials: {
    label: "Staff credentials",
    pilot: true,
    tenantOverridable: false,
    note: "the credential board; also backs check-in wristbands / QR (spec 056 2.8).",
  },
  consents: { label: "Consents", pilot: true, tenantOverridable: false },
  accessLog: { label: "Access log", pilot: true, tenantOverridable: false },
  emergency: { label: "Emergency alerts & roll call", pilot: true, tenantOverridable: false },
  // --- money ------------------------------------------------------------------------
  invoices: {
    label: "Invoices",
    pilot: true,
    tenantOverridable: false,
    note: "issue, record a transfer / cash payment, void and remind are all on http.",
  },
  payments: {
    label: "Orders, payments & refunds",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  memberships: { label: "Memberships", pilot: true, tenantOverridable: false },
  expenses: {
    label: "Expenses",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  payroll: {
    label: "Payroll",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  financeOps: {
    label: "Finance overview & commerce ops",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  // --- communication ----------------------------------------------------------------
  announcements: { label: "Announcements & delivery log", pilot: true, tenantOverridable: false },
  messages: {
    label: "Messaging threads",
    pilot: true,
    note: "on in production (owner decision 28 Nov 2026, all on, FIG-88; off for the Oryx pilot under D2, ACA-2011, before); an operator can still turn it off per academy.",
  },
  community: {
    label: "Academy community",
    pilot: false,
    note: "spec 055: feed, stories, comments, reactions, live. On in staging; off in production until the owner signs apps/academorix/docs/src/internal/policies/dpia-academy-community.md (decision CD-9, 2026-11-12: one pilot academy at a time, switched on by an operator once it has a moderation contact and a safeguarding lead). The server also refuses every new post, comment, reaction and live room while an academy has no moderation contact or no safeguarding lead (readiness gate), and while the config store can't be read the server answers the academy's last-known value, then this default (off in production).",
  },
  marketing: {
    label: "Marketing",
    pilot: true,
    note: "spec 048 Phase 1 (+ SMS). On in production again (owner decision 28 Nov 2026, all on, FIG-88), after D2 (ACA-2011, 21 Nov 2026) had cut it from the Oryx pilot; an operator can still turn it off per academy. A promotional send still needs an opt-in in the consent ledger and the notifications layer.",
  },
  reports: { label: "Reports & exports", pilot: true, tenantOverridable: false },
  frontDesk: {
    label: "Front desk",
    pilot: true,
    tenantOverridable: false,
    note: "a business type without reception leaves it out unless an operator adds it to the type for the academy (tenancy); the server refuses it by type (TYPE_GATED_MODULES).",
  },
  workforce: {
    label: "Workforce (duty rota, swaps, leave, clocking)",
    pilot: true,
    note: "services/workforce/workforce, the console's /workforce pages (People on the rail, for workforce.view / workforce.manage) and the staff app's clock and work phone: on in production (CTO ruling 2 Dec 2026, FIG-88, the owner's all features ON for 14 Dec; off for the pilot before). An operator can still turn it off for one academy with a tenant override; the endpoints then answer failed_precondition workforce_module_off and the console lists no Workforce page.",
  },
  mediaday: {
    label: "Media day (AI studio portraits)",
    pilot: false,
    staging: false,
    note: "server only so far (services/showcase/mediaday, fake provider only): off in staging and production (development may switch it on for local work) until the owner signs the Media day privacy assessment and the AI portrait consent exists. An operator turns it on for one academy with a tenant override; the endpoints answer failed_precondition mediaday_module_off while it is off.",
  },
  showcase: {
    label: "Showcase (the academy's studio)",
    pilot: false,
    note: "services/comms/showcase and the console's Marketing > Showcase (spec 059, ACA-2483): renders new pictures of children, so it is off in production until the video renderer is wired (SC-1) and the Showcase DPIA addendum is signed (SC-9); on in staging with the demo academy's fake media. An operator turns it on for one academy with a tenant override; every endpoint answers failed_precondition showcase_module_off while it is off.",
  },
} as const satisfies Record<string, ModuleFlag>;

export type ModuleKey = keyof typeof MODULE_FLAGS;

/**
 * The modules a pilot academy starts with switched off. Owner decision P-2 (2026-11-10) named five;
 * the 2026-11-14 launch-scope decision switched those on; decision D2 (2026-11-21, ACA-2011) cut the
 * Oryx pilot back to a smaller set; the owner's "all on now" (2026-11-28, FIG-88) switched the
 * seventeen D2 modules on again (messaging and the money, booking, development, competition,
 * enrolment, marketing and identity document modules); the CTO's ruling of 2026-12-02 (FIG-88,
 * all features ON for 14 Dec) took `workforce` off this list. Left off: `community` (waits for the
 * owner's signature on its DPIA), `globalIds` (the person registry is not set up), `wearables`
 * (Footbar is configured, off until an operator turns it on), `mediaday` (AI portraits of
 * children: waits for its privacy assessment) and `showcase` (new pictures of children: waits for
 * its video renderer, SC-1, and its DPIA addendum, SC-9). Staging keeps them on (bar `globalIds` /
 * `wearables` / `mediaday`) so testers still see them. Each entry here must be `pilot: false`
 * above, so a change to either is a test failure until both agree.
 */
export const PILOT_OFF_MODULES = [
  "wearables",
  "community",
  "globalIds",
  "mediaday",
  "showcase",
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
 * production: `pilot`; a tenant override unless `tenantOverridable: false`, never a user override);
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
  | { kind: "enum"; values: readonly string[]; allowEmpty?: boolean }
  /** A comma list of plain public hostnames ("" = none), at most `max`. */
  | { kind: "domains"; max: number }
  /** A comma list of keys that each match `itemPattern` ("" = none), no repeats, at most `max`. */
  | { kind: "list"; itemPattern: string; max: number; example: string }
  /**
   * A JSON object of key → one of `values` ("" = none): keys match `keyPattern`, at most `max`
   * entries, `maxLength` characters of text.
   */
  | {
      kind: "json-map";
      keyPattern: string;
      values: readonly string[];
      max: number;
      maxLength: number;
      example: string;
    };

/** Model ids on the Claude API: `claude-…`, lower case, digits, dots and dashes. */
export const ANTHROPIC_MODEL_ID = "^claude-[a-z0-9]+(?:[.-][a-z0-9]+){0,11}$";
/**
 * Model ids offered on Bedrock: derived from the allow-list in bedrock-offers.ts (`BEDROCK_MODELS`),
 * the same list the server checks (services/platform/ai/src/modules/ai/functions/bedrock-policy.function.ts).
 */
export { BEDROCK_MODEL_ID };
/**
 * The web search domains `ai.webSearch.allowedDomains` starts with (ACA-1423, AI-D25): the
 * rule-makers' and federations' sites for the sports Academorix serves, plus the WHO. Operators
 * edit the list in Ops; the format still caps it at 20 plain hostnames.
 */
export const WEB_SEARCH_SEED_DOMAINS = [
  "theifab.com",
  "fifa.com",
  "the-afc.com",
  "uaefa.ae",
  "fiba.basketball",
  "worldathletics.org",
  "worldaquatics.com",
  "itftennis.com",
  "padelfip.com",
  "who.int",
].join(", ");
/** AI capability keys on a switch list (`parseCapabilitySwitches` in @academorix/domain). */
export const CAPABILITY_KEY = "^[a-z][a-z0-9.-]{0,59}$";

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
      if (v === "" && f.allowEmpty) return null;
      return f.values.includes(v) ? null : `must be one of: ${f.values.join(", ")}`;
    case "list": {
      if (v === "") return null;
      const items = v.split(",");
      const re = new RegExp(f.itemPattern);
      const bad = items.find((i) => !re.test(i));
      if (bad !== undefined)
        return `"${bad.slice(0, 60)}" is not a valid entry; the list is kept in one canonical form: ${f.example}, lower case, separated by commas with no spaces`;
      if (new Set(items).size !== items.length) return "an entry is listed twice";
      return items.length <= f.max ? null : `at most ${f.max} entries`;
    }
    case "json-map": {
      if (v === "") return null;
      if (v.length > f.maxLength) return `at most ${f.maxLength} characters`;
      let raw: unknown;
      try {
        raw = JSON.parse(v);
      } catch {
        return `not valid JSON; write an object like ${f.example}`;
      }
      if (!raw || typeof raw !== "object" || Array.isArray(raw))
        return `must be a JSON object like ${f.example}`;
      const entries = Object.entries(raw);
      if (entries.length > f.max) return `at most ${f.max} entries`;
      const re = new RegExp(f.keyPattern);
      for (const [k, val] of entries) {
        if (!re.test(k)) return `"${k.slice(0, 60)}" is not a valid key`;
        if (typeof val !== "string" || !f.values.includes(val))
          return `"${k.slice(0, 60)}" must be one of: ${f.values.join(", ")}`;
      }
      return null;
    }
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
      // packages/academorix/cli/src/core/scripts/check/module-gates.script.mjs reads these two lines (ACA-2583, ACA-2630).
      tenantOverridable: m.tenantOverridable ?? true,
      userOverridable: false,
      ...(m.note ? { note: m.note } : {}),
    };
    return [k, def];
  }),
) as ModuleFlagDefinitions;

/**
 * A boolean capability that is on in staging and production from launch (owner decision
 * 2026-11-14, "everything in launch scope": the AI phase 4, Match Day, auto stories and video
 * flags). Development keeps what it had (off), so a local backend and `encore test` start from the
 * flag off and a test turns it on. Each feature is still gated by the check the owning service
 * makes (the academy's own AI switch, the accepted notice, the child's consent, the minors rule, a
 * moderation contact, ...); a Platform Operator can still turn one off globally or per academy.
 */
const onFromLaunch = (label: string, tenantOverridable: boolean): FlagDefinition<"boolean"> => ({
  label,
  kind: "capability",
  type: "boolean",
  default: { development: false, staging: true, production: true },
  tenantOverridable,
  userOverridable: false,
});

/**
 * A capability that is on in staging and off in development and production, for one of two reasons
 * (owner decision 2026-11-14, tightened 2026-11-15):
 *  - the real worker behind it does not exist yet: the video analysis runner is the local fake
 *    everywhere (`video.analysis.runner`), which returns one canned fixture result for any upload,
 *    so a production academy would see invented players, stats and clips for real children;
 *  - the owner has not yet signed the privacy assessment that covers it: the AI agent addendum
 *    (`apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md`, section 3 rows) says no such flag turns on in
 *    production before the section 7 signature. Owner decision 2026-11-25 ("enable all ai day 1")
 *    moved most AI flags of that list to `onFromLaunch`; still here: `stories.auto` (not an AI
 *    flag) and the ones the CTO held for the owner (`ai.workflows.termReports`, `ai.operator.assist`).
 * Production follows the owner's decision: flip the default here once it is recorded.
 * One more reason since ACA-1439 (CTO decision 26 Nov on the owner's "apply all
 * recommendations"): a redesign that must pass a parity check before production
 * (`studio.layout.v2`, until the v1/v2 board-parity check).
 */
const onInStagingOnly = (label: string, tenantOverridable: boolean): FlagDefinition<"boolean"> => ({
  label,
  kind: "capability",
  type: "boolean",
  default: { development: false, staging: true, production: false },
  tenantOverridable,
  userOverridable: false,
});

/**
 * A boolean capability that is off in every environment until a Platform Operator turns it on
 * (what stays dark after the 2026-11-14 launch-scope decision: see each flag's note).
 */
const offEverywhere = (label: string, tenantOverridable: boolean): FlagDefinition<"boolean"> => ({
  label,
  kind: "capability",
  type: "boolean",
  default: { development: false, staging: false, production: false },
  tenantOverridable,
  userOverridable: false,
});

/** The tier flags (`ai.model.deep` / `.main` / `.fast` / `.vision`), one per tier. */
type TierFlagKey = (typeof MODEL_TIER_FLAG)[ModelTier];
function tierFlags(): Record<TierFlagKey, FlagDefinition<"string">> {
  const LABEL: Record<ModelTier, string> = {
    deep: "Academorix AI: deep tier model on Bedrock (planning, agentic loops)",
    main: "Academorix AI: main tier model on Bedrock (assistant chat, help)",
    fast: "Academorix AI: fast tier model on Bedrock (summaries, labels, classify)",
    vision: "Academorix AI: vision tier model on Bedrock (any call with an image)",
  };
  const def = (tier: ModelTier): FlagDefinition<"string"> => {
    const d = MODEL_TIER_DEFAULT[tier];
    return {
      label: LABEL[tier],
      kind: "capability",
      type: "string",
      default: { development: d, staging: d, production: d },
      format: { kind: "enum", values: MODEL_TIER_ALLOW[tier], allowEmpty: true },
      tenantOverridable: false,
      userOverridable: false,
    };
  };
  return {
    [MODEL_TIER_FLAG.deep]: def("deep"),
    [MODEL_TIER_FLAG.main]: def("main"),
    [MODEL_TIER_FLAG.fast]: def("fast"),
    [MODEL_TIER_FLAG.vision]: def("vision"),
  } satisfies Record<TierFlagKey, FlagDefinition<"string">>;
}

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
   * Interim EU hosting (ACA-3137, owner via the CTO, FIG-88, 3 Dec 2026): ON while a cell runs in an
   * interim EU place (AWS Milan eu-south-1, the owner's choice, or Paris eu-west-3, the fallback;
   * `INTERIM_REGION_REGISTRY` in @academorix/domain). OFF by default everywhere. Env rule: config
   * forces it ON wherever the self-hosted host says it runs in eu-south-1 or eu-west-3
   * (`ACADEMORIX_SELFHOST_REGION`, services/platform/service-kit/residency-interim.ts
   * `withResidencyRule`), and a stored OFF does not turn it off there; an operator can also switch it
   * ON anywhere. While it is on the backend logs one neutral startup line and Ops shows a banner,
   * both naming the running region, and /trust shows the owner's region display. It refuses nothing:
   * the owner signed the interim EU package (3 Dec), so imports run and medical stays on. Global only.
   */
  "residency.interimEu": offEverywhere(
    "Interim EU hosting (Milan eu-south-1, Helsinki eu-hel-1 or Paris eu-west-3)",
    false,
  ),
  /**
   * Website leads to the CRM: the landing's demo and DPA requests are sent to the
   * self-hosted Twenty CRM (crm.academorix.com, UAE) as a Person plus an Opportunity
   * (`services/academorix/marketing/src/modules/website_leads/actions/crm-twenty.action.ts`). Server-side only, off everywhere; it also needs
   * the secrets `TwentyApiKey` and `TwentyBaseUrl`. Global only: a lead has no academy.
   */
  "marketing.crm.twenty": {
    label: "Website leads to the Twenty CRM",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The Meta ad-account connector (ACA-1521): an academy connects its OWN Meta ad account so Boost
   * can run adverts there (the academy pays Meta directly). OFF in every environment until a
   * Platform Operator turns it on for one academy in Ops (owner decision 28 Nov late, FIG-88: off by
   * default per academy, an Ops switch). Read per request by marketing from the flag store only
   * (fail closed); connecting also needs the Ads connector add-on and the Meta app
   * (`MetaAdsAppSecret`). Never on an all-on list.
   */
  "marketing.metaAds": offEverywhere("Meta ad-account connector", true),
  /**
   * Boost (ACA-1521, ideas bank B5): one promotion as an advert in the academy's Meta ad account
   * and on its own marketing channels (a campaign, so every consent rule holds). OFF in every
   * environment until a Platform Operator turns it on for one academy in Ops. Read per request by
   * marketing from the flag store only (fail closed); the hourly check pauses a running advert
   * when it goes off. Never on an all-on list.
   */
  "marketing.boost": offEverywhere("Boost on Meta and the academy's own channels", true),
  /**
   * Passwordless sign-in to Ops by an emailed link or code (`services/id/identity/src/modules/operator/services/operator-sign-in.service.ts`,
   * audit `handover/reports/operator-signin-audit-2026-11-17.md`). ON in every environment from day 1 (owner rule,
   * 20 Nov: every feature ships enabled, its switch an Ops setting; ACA-1976): the Ops sign-in screen asks only for
   * the emailed code. A Platform Operator can still turn it off for the whole platform (a kill switch). Read per
   * request by the identity service (a Better Auth plugin is built once at boot): only an answer from the flag store
   * is the reading, a store that cannot be read is "unknown" and is treated as off. Off or unknown, the three routes
   * answer not_found and send no email, Ops takes its password sign-in and reset again, `inviteOperator` is refused,
   * and an account with no password may not manage two-step verification at all (verdict SI-3: on, only an account
   * on the Ops roster may). The enrolment and factor guards stay on whatever it says. Global only: no academy or
   * user can switch it.
   */
  "identity.operatorSignIn": {
    label: "Passwordless sign-in to Ops",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Desktop sign-in through the system browser (`services/id/identity/src/modules/identity/actions/desktop-sign-in.action.ts`, ACA-2854): the
   * desktop app opens the console's `/desktop/authorize` page with a PKCE (S256) challenge, the browser mints a
   * one-time code for this environment's callback (`academorix-staging://` on staging, `academorix://` in
   * production), and the app exchanges it for a session of its own. A kill switch read per request by the identity
   * service: off, or a store that cannot be read, and the mint and the exchange answer not_found as if they did not
   * exist (signing out of the app always works). On in development and staging; OFF in production until the desktop
   * app is signed (ACA-761) and the cutover, when a Platform Operator turns it on. Global only: no academy or user can
   * switch it.
   */
  "identity.desktopBrowserSignIn": {
    label: "Desktop sign-in through the browser",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * "Remove from academy" and "Leave this academy" (`services/id/identity/src/modules/identity/actions/academy-removal.ts`, ACA-2773): an
   * owner or admin removes a person, or a member leaves, and the membership, every grant, every session in that
   * academy, the person's API keys and pending invites end at once. A kill switch read per request by the identity
   * service: off, or a store that cannot be read, and the two endpoints answer not_found. The directory path (SCIM
   * `active:false`, SCIM DELETE, the last single sign-on group removed) is the security fix itself and never waits
   * for it. On in development and staging; OFF in production until the console's removal confirm and leave screens
   * exist (their boards are design-first, ACA-2786) and a Platform Operator turns it on. Global only: no academy or
   * user can switch it.
   */
  "identity.academyRemoval": {
    label: "Remove from academy and leave an academy",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Support sessions from Ops (ACA-2638, ACA-3951, board OpsSupport, spec 046): with it on, an
   * operator with `support` and a fresh second factor may start a session under an open Support
   * Grant from Ops (30 minutes, 1 hour or 4 hours, never past the grant, with a reason the owner
   * reads in the audit log), continue it in the console, and export the session log (recorded in
   * the operator trail with its count). With it off those three are refused; the sessions list and
   * the preview still read. HIGH (FIG-88): OFF in production until the test track has walked it; on
   * in development and staging. A missing or unreadable flag reads as off (refused). Global only.
   */
  "support.opsSessions": {
    label: "Support: start sessions and export the log from Ops",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * An academy owner or admin resets a staff member's second step (ACA-2767,
   * `services/id/identity/src/modules/identity/actions/staff-factor-reset.ts`): Staff detail, Security, "Reset second step". A kill switch
   * read per request by the identity service: off, or a store that cannot be read, and the endpoint answers not_found
   * as if it did not exist. On in development and staging; OFF in production until the console drawer has its board
   * (ACA-2786 item 2) and the reset has passed its staging run, when a Platform Operator turns it on. Global only: no
   * academy or user can switch it.
   */
  "identity.staffFactorReset": {
    label: "Owners and admins reset a staff member's second step",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * A member who lost every second factor recovers by themself after a wait (ACA-2768,
   * `services/id/identity/src/modules/identity/actions/member-recovery.ts`): "Can't use any of these?" on the second step
   * emails a code that works in the asking browser, the request waits 72 hours (longer where an
   * academy says so), every address and device is told with a "This wasn't me" link, then the factors
   * are cleared and set-up is due for 24 hours. A kill switch read per request by the identity
   * service: off, or a store that cannot be read, and the start and code routes answer not_found as if
   * they did not exist and no request completes or is shortened (cancelling and stopping still work).
   * On in development only. OFF in staging AND production until the cancel page those links open
   * (`/recover/cancel#t=…`, design-first: ACA-2786 item 2) and the waiting page exist: without it
   * every "This wasn't me" link would be dead, and staging holds real pilot accounts. Then staging
   * first (its Playwright run), and production when a Platform Operator turns it on. Global only: no
   * academy or user can switch it.
   */
  "identity.memberRecovery": {
    label: "Members recover a lost second step after a wait",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Change email, change password and an owner's or admin's proposed address (ACA-2771,
   * `services/id/identity/src/modules/identity/actions/email-change.ts`, `email-change-proposal.ts`, `password-change.ts`): a code to the new
   * address and a 7-day undo for the old one; the current password (or a step-up) for a new password. A kill switch read
   * per request by the identity service: off, or a store that cannot be read, and those endpoints answer not_found as if
   * they did not exist; the undo link always works (a change already made is never stranded). On in development and
   * staging; OFF in production until the change-email boards exist (ACA-2786 item 2) and the flows have passed their
   * staging run, when a Platform Operator turns it on. Never in an all-on list. Global only: no academy or user can
   * switch it.
   */
  "identity.accountChanges": {
    label: "Change email and password; owners and admins propose a staff member's email",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * "Don't ask again on this device" (ACA-2770, `services/id/identity/src/modules/identity/actions/trusted-devices.ts`,
   * `trusted-device-plugin.ts`): a device the member trusted right after a sign-in with the authenticator app skips the
   * second step of their next password sign-in there, never a step-up, for up to the realm policy's days
   * (`security.trustedDevice.days`: off, 7, 14 or 30; an academy may only shorten it); never for operators, officials or
   * a role an academy marks "always ask". A kill switch read per request by the identity service: off, or a store that
   * cannot be read, and no device is trusted or used (the box is not offered; the trust and sign-in routes answer
   * not_found); the list and "Forget" keep working. On in development and staging; OFF in production until the staging
   * run of the box and the list; then a Platform Operator turns it on. Never in an all-on list. Global only: no academy
   * or user can switch it.
   */
  "identity.trustedDevices": {
    label: "Don't ask again on this device: trusted devices by realm policy",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * An athlete's own login and the 18th-birthday handover (ACA-2775, `services/academorix/people/src/modules/athletes/actions/own-login-invites.ts`,
   * `services/academorix/people/src/modules/athletes/actions/handover.ts`): staff or a guardian invites an athlete to their own login from the academy's
   * minimum age (13 to 18; adults always), a minor's invite waits for a guardian's yes, and the accept asks the date of
   * birth on the record; the daily handover job tells the athlete and guardians 30 days before the 18th birthday and on
   * the day makes the athlete the owner of their consents (safety) and their guardians former guardians (no default
   * access), ending the guardian copy on their threads (messaging); the athlete may give a former guardian payments or
   * everything back. A kill switch read per request and per job run by people and safety: off, or a store that cannot
   * be read, and the endpoints answer not_found, the job does nothing and consents keep their guardian decider. On in
   * development and staging; OFF in production until the handover notices and screens have their board (ACA-2786) and the
   * staging run; then a Platform Operator turns it on. Never in an all-on list. Global only.
   */
  "identity.athleteOwnLogin": {
    label: "Athlete's own login and the 18th-birthday handover",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * A guardian helps a minor back into their own login (ACA-2776, `services/academorix/people/src/modules/athletes/actions/own-login-help.ts`,
   * `services/id/identity/src/modules/identity/actions/athlete-login-help.ts`): an active guardian with parental authority, after a fresh
   * step-up, ends the athlete's sessions, may remove their passkeys and sends a new sign-in invite to the address or
   * verified number the athlete's own account already holds (typed to confirm, never a new one). Refused from 18 and
   * after the handover; every co-guardian is told, the athlete is told on next sign-in, audited and in the family's
   * access log. A kill switch read per request by people and identity: off, or a store that cannot be read, and the
   * endpoint answers not_found. On in development and staging; OFF in production until the family app's flow has its
   * board (ACA-2786 item 3) and the staging run; then a Platform Operator turns it on. Never in an all-on list.
   * Global only.
   */
  "identity.guardianLoginHelp": {
    label: "A guardian helps a minor back into their own login",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Duplicate accounts, link and merge (ACA-2777, `services/id/identity/src/modules/identity/actions/account-merge*.ts`,
   * `services/platform/support/src/modules/support/actions/account-merge.ts`): a person signed in to account A proves account B (a sign-in to B in
   * the same flow, with B's second step) and merges B into A, choosing the primary address; or, for someone who can't
   * prove one, two operators holding `support` ask and approve, both accounts are told and it runs 72 hours later
   * unless stopped. Memberships, grants, guardian links, passkeys, linked identities and every service's rows move
   * (`account-merged`); B is closed and its address is A's alias for 90 days. Refused for operators and officials, SSO,
   * mid-recovery or deletion, two different national identities. A kill switch read per request by identity: off, or
   * a store that cannot be read, and every route answers not_found (a merge can still be stopped). On in development
   * and staging; OFF in production until the account and Ops screens have their board (ACA-2786) and the staging run;
   * then a Platform Operator turns it on. Never in an all-on list. Global only.
   */
  "identity.accountMerge": {
    label: "Merge duplicate accounts",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Ownership transfer (ACA-2774, `services/platform/iam/src/modules/grants/actions/ownership-transfer.ts`,
   * `services/platform/tenancy/src/modules/tenancy/actions/org-ownership-transfer.ts`): an owner offers an academy or an organization to an admin
   * with a verified address, who accepts from their own session; both confirm with a strong step-up; the offer lapses
   * after 7 days. A kill switch read per request by iam and tenancy: off, or a store that cannot be read, and every
   * ownership endpoint answers not_found (the owner role stays guarded on every grant path whatever the flag says). On in
   * development and staging; OFF in production until the console's offer and accept screens have their board
   * (ACA-2786 item 2) and the staging run; then a Platform Operator turns it on. Never in an all-on list. Global only.
   */
  "identity.ownershipTransfer": {
    label: "Ownership transfer: an owner hands an academy or organization to an admin",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Session tokens hardened (ACA-2783, `services/id/identity/src/modules/identity/actions/refresh-tokens.ts`): the phone and desktop apps trade
   * their session token for a ten-minute access JWT and a single-use rotating refresh token (`/identity/tokens/start`).
   * A kill switch read by the identity service (30 s cache): off, or a store that cannot be read, and the start is
   * refused, so the app keeps its session token exactly as an older app does. A family already started keeps working
   * when it is switched off (nobody is signed out). On in development and staging; OFF in production until the phone
   * app that uses it has shipped and passed its staging run. Global only.
   */
  "identity.refreshRotation": {
    label: "Rotating refresh tokens for the phone and desktop apps",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Session token rotation (ACA-2769, `services/id/identity/src/modules/identity/actions/session-rotation.ts`): a step-up and
   * an academy switch replace the session's token in the same answer, and a role given or taken marks
   * the member's sessions so the old token can only be swapped. Off, or a store that cannot be read,
   * and no token is replaced (the step-up and the switch work as before). On in development and
   * staging; OFF in production until its staging run. Global only.
   */
  "identity.sessionRotation": {
    label: "Session tokens are replaced on step-up, academy switch and role change",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Idle expiry for members' own sessions (ACA-2783, `services/id/identity/src/modules/identity/actions/session-idle.ts`): 24 hours without a
   * request on the web and in the desktop app, 14 days on the phone, or sooner when an academy's session lifetime is
   * shorter. Off, or a store that cannot be read, and no session is ended for idleness (activity is still recorded). On
   * in development and staging; OFF in production until its staging run. Global only.
   */
  "identity.sessionIdleExpiry": {
    label: "Members' sessions end when idle",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The emailed step-up code for a member who HAS a passkey or an authenticator app (ACA-2901, CTO
   * 30 Nov: the owner was locked out of staging by an idle lock that offered nothing but a
   * passkey). On: `POST /identity/me/step-up/code` sends, and `POST /identity/me/step-up` accepts,
   * the code mailed to the member's own address even when they have a factor, so the lock screen
   * and every "Confirm it's you" always have a way out. The proof is still stamped `email_code`,
   * which no strong-factor action, realm or operator surface accepts; an operator and an
   * authority principal stay refused whatever it says. Off (production until the CTO decides):
   * the 16 Nov rule, an enrolled member confirms with the enrolled factor or a backup code. The
   * lock screen's escape is NOT behind this flag (CTO ruling 30 Nov): a member whose only factor is
   * a passkey may always unlock their own locked session with the emailed code (audited,
   * rate-limited, always told; "This wasn't me" in the notice only while this flag is on). Global
   * only.
   */
  /**
   * Cloudflare Turnstile on password sign-in and password reset (ACA-2952 wave 2;
   * `services/id/identity/src/modules/identity/actions/password-turnstile-rule.ts`): while on, a browser's password
   * sign-in (`/auth/sign-in/email`), reset request (`POST /identity/password/forgot`, Better Auth's
   * `/request-password-reset` and `/forget-password`) and reset confirm (`POST /identity/password/reset`,
   * `/reset-password`) need a Turnstile token (actions `password-sign-in`, `password-reset`,
   * `password-reset-confirm`). FAIL CLOSED once asked: no token, a failed check, another form or
   * host, an unreachable Cloudflare or an unset `TurnstileSecretKey` refuse. Asked only of a request
   * with an `Origin` that is not the Ops origin (the native apps send none and are bounded by the
   * per-address and per-network limits, as for the sign-in link). An unreadable flag keeps the last
   * reading, else off, so a config outage never stops sign-in. Off in every environment (inert)
   * until the CTO has applied infra/cloudflare and the owner has placed the keys. Global only.
   */
  "identity.turnstile.passwordForms": offEverywhere(
    "Cloudflare Turnstile on password sign-in and password reset",
    false,
  ),
  "identity.emailStepUpForEnrolled": {
    label: "Code by email for members with a passkey or app",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The revoked-before check (ACA-2919, `services/id/identity/src/modules/identity/actions/token-revocation.ts`): the authHandler refuses
   * every credential issued before the member's stamp (This wasn't me, Sign out everywhere, a reset, a removal ...)
   * and every JWT whose session ended, within 5 s. Read by the identity service every 5 s; a store that can't be read
   * keeps the last good reading, or runs the check (fails closed). On in development and staging. OFF in production
   * (HIGH) until the test track's adversarial verify of ACA-2919 passes, when a Platform Operator turns it ON.
   * Once on, it never goes off through the flag store (a plain "off" is refused): turning it off is the Ops incident
   * pause (operator with platform_config, a fresh second factor and a reason; audited; academy owners and Ops told),
   * which turns it back on by itself after 60 minutes. The stamps are written whatever it says. ACA-2901 f3/f4
   * (`identity.emailStepUpForEnrolled`) and ACA-2773 (`identity.academyRemoval`) go on in production only after this
   * one is on. Global only: no academy or user can switch it.
   */
  /**
   * ACA-2952 (CTO 1 Dec, no code, token or secret in a URL path or query): the links the PHONE APP opens
   * carry their credential in the fragment (the app's magic link `https://<site>/auth/magic#token=…`, the
   * family invite `https://<site>/join#token=…`). An app build from before
   * ACA-2952 reads only the query, so this stays OFF in production until the app release that reads the
   * fragment is live; then a Platform Operator turns it ON. Off: the magic link keeps `?token=`, the
   * invite `/join/<token>`.
   * Console and website links are not behind it (their old links redirect once to the fragment form).
   * Global only.
   */
  "identity.appLinksInFragment": {
    label: "App links carry their code in the fragment",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  "identity.tokenRevocationCheck": {
    label: "Ended sessions stop working at once (revoked-before check)",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Long-lived sockets re-check their credential (ACA-2769, CTO 1 Dec): `/website/sync`,
   * `/studio/sync/:boardId` and `/assistant/chat` ask identity (`identity.connectionLive`) before
   * each write batch and at most every 60 s whether the session or API key, the account and the
   * membership still stand, and close with `signed_out` when they don't. Off: identity answers
   * "live" without reading anything (the 30-minute lifetime cap applies either way). On in
   * development and staging; OFF in production until the test track's adversarial verify (owner
   * law, FIG-88 30 Nov: HIGH items ship with their flag off), then a Platform Operator turns it on.
   * Global only.
   */
  "identity.socketRevocationCheck": {
    label: "Open sync sockets stop when access ends",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * "Confirm it's you" policy (ACA-3565, `services/platform/service-kit/step-up-policy.ts`, the rule in
   * `@academorix/domain` step-up-policy.ts): the always-asked acts (payout bank account, payroll bank
   * file, closing the academy, ownership transfer, installing an app that can change records) ask a
   * fresh passkey or app code with their own window, and the academy's own rows (`security.stepUp.actions`:
   * refunds above an amount, deleting a team, messaging all families, changing a role) ask too. Read
   * per request by each service; a read that fails applies the policy (fail closed). Off: every act
   * keeps today's guard. An ACCESS GATE (CTO 3 Dec, ACA-4005): guarded by default in every
   * environment, production included; a missing stored row or an unreadable flag store reads as
   * guarded (`stepUpPolicyEnforced`, @academorix/domain step-up-policy.ts), and a stored OFF row is
   * the only kill switch. Global only.
   */
  "security.stepUpPolicy": {
    label: "Confirm it's you policy for sensitive actions",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Owner rank (ACA-2894, `services/platform/iam/src/modules/grants/actions/owner-rank.ts`): only an owner gives owner rank (the
   * owner role, an owner-only permission, or a custom role holding one), at any node and in their own
   * session, never an admin; and an owner made in the last 90 days by someone in a safeguarding lead
   * grant (the giver, the grantee or whoever asked them) is not a different owner for the 90-day
   * confirmation (ACA-2885). Read per request by iam; a read that fails keeps the guards on. On in
   * development and staging; OFF in production until the staging run (owner law, FIG-88 30 Nov:
   * HIGH items ship with their flag off), then a Platform Operator turns it on. Global only.
   */
  "iam.ownerRank": {
    label: "Owner rank: only an owner makes an owner; self-made owners don't confirm",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Report export guard (ACA-3228, `services/academorix/reports/src/modules/reports/functions/export-guard-flag.function.ts`,
   * the rule in `@academorix/domain` reports/export-guard.ts): an export whose rows name people
   * (arrears, coach utilisation, attendance by athlete or coach) needs a reason, kept on its
   * `report.exported` audit record, and a passkey or app code proved in the last 10 minutes; a
   * report run or export past 10,000 rows stops with "narrow the filters". Read per request and fail
   * closed: only an OFF the flag store answers turns it off; an unreadable store or a failed read
   * applies the guard. Off: today's export (enrolment only, no reason, no row stop).
   * An access gate (CTO ruling 3 Dec, ACA-4005): GUARDED by default in every environment,
   * production and every self-hosted environment included (each maps to one of the three columns
   * below). No stored row means guarded; a stored global OFF, written by a Platform Operator, is the
   * only kill switch. Pinned per environment in __tests__/report-export-guard-flag.test.ts. Global
   * only.
   */
  "reports.exportGuard": {
    label: "Report exports that name people ask why, and reports stop at 10,000 rows",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Idempotent refusal replay (ACA-2911, `services/platform/iam/src/modules/grants/actions/dsl-refusal-flag.ts`):
   * a refused safeguarding lead grant whose confirmation request is already waiting for an owner
   * (the same request retried, same Idempotency-Key or not) does not send the owners a second
   * "confirmation needed" notice. The refusal, its audit line and the stored request are unchanged.
   * Read per request by iam; a read that fails leaves it off. OFF everywhere until a Platform
   * Operator turns it on (owner law, FIG-88: new safeguarding behaviour ships flag off in
   * production). Global only.
   */
  "iam.dslRefusalReplay": {
    label: "A retried safeguarding lead refusal does not notify the owners again",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Care-files writes refused where no malware scanner runs (ACA-3142, CTO ruling 2 Dec;
   * `services/platform/files/src/modules/files/actions/scan.action.ts`, `careUploadGate`). ON refuses
   * every write of new content into the private `care-files` bucket (an upload link, the bytes, a
   * completed upload, a generated file, a reuse or media copy, a staff photo copy) with
   * `files_scanning_unavailable`, before any row, link or object exists. Read per request by files.
   * OFF by default everywhere, so Encore Cloud is unchanged (a read that fails is open there, whose
   * scanner gate already fails closed). On a self-hosted environment the files service's self-host
   * guard behaves as if it were ON whatever it says (OFF or unreadable refuses too, and the boot
   * check logs an error naming this key), so a production self-host never depends on a runbook step
   * to turn it on; a staging self-host follows it only with
   * `ACADEMORIX_ALLOW_CARE_UPLOADS_WITHOUT_SCANNER=staging` in its `.env`. Global only.
   * ON in production since 9 Dec 2026 (ACA-4070: production runs self-hosted with Hetzner, where no
   * scanner runs yet), so the stored value says what the self-host guard already does.
   */
  "files.careFiles.requireScanner": {
    label: "Refuse care-file uploads where no malware scanner runs (self-host)",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: true },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The safeguarding minimum of document types and incident kinds (ACA-2708, carried from ACA-1938;
   * `services/academorix/people/src/modules/athletes/actions/document-type-gate.ts`, `services/care/safety/src/modules/safety/listeners/incident-kind-gate.ts`).
   * With it on: an academy's `documents.hiddenTypes` can no longer hide the medical form, the photo
   * consent or "Other document"; the people service refuses a new document (or a type changed to one)
   * of a type the academy hides (`people_document_type_off`); the academy's `incidents.hiddenKinds`
   * (Ops sets the platform default, an academy its own) is honoured and a new incident report of a
   * switched-off kind is refused (`safety_incident_kind_off`), never injury, illness or other. Off,
   * or a store that cannot be read, and everything stays as before: nothing is refused and stored
   * hidden types apply as they are. Read per request by people and safety and by the console and
   * mobile lists. On in development and staging; OFF in production (HIGH: safeguarding, FIG-88
   * ship-first rule) until its staging run, then a Platform Operator turns it on. Global only.
   */
  "care.safeguardingTypeMinimum": {
    label: "Document and incident types: academy lists with a safeguarding minimum",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Consent data minimum (ACA-3017, HIGH: child data and consent; `services/care/safety/src/modules/read_model/services/core.service.ts`
   * `refuseGuardianDecisionForAdultNow`, `services/academorix/people/src/modules/athletes/actions/guest-visit-minimise.ts`). With it on:
   * (1) safety asks people, the owner of the birth date, before it accepts a guardian's consent decision for an athlete its own
   * copy still shows as a child, so a birth date corrected by staff to 18 or over refuses at once (`safety_adult_decides_consent`)
   * instead of after the copy catches up; people not answering refuses (fails closed); (2) once an academy's old guest-visit
   * ticks (the guardian's photo and emergency-treatment answers the desk used to record) have been handed to the Consent
   * Centre, people clears them from `guest_visits`, so the guest-visit row keeps only the visit window and the visitor-terms
   * acceptance. Off, or a store that cannot be read, and everything stays as before. On in development and staging; OFF in
   * production (HIGH: child data, FIG-88 ship-first rule) until its staging run, then a Platform Operator turns it on.
   * Global only.
   */
  "care.consentDataMinimum": {
    label:
      "Consent data minimum: people's birth date decides, guest visits keep no guardian answers",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Medical read reason (ACA-3500, HIGH: medical data; `services/care/medical/src/modules/medical/services/read-reason-flag.service.ts`,
   * `@academorix/domain` read-reason.ts). With it on, a medical staff read of someone else's child
   * (`GET /medical/profiles/:athleteId`) is refused with `medical_read_reason_required` until the reader
   * picks a listed reason (`reasonKind`); the audit log and the family's Who viewed then carry the
   * server's words for it after the basis ("Medical staff · Pre-session check"). The phone asks on that
   * refusal (board MobileSafetyMedical frame 10), the console on its reason prompt (ACA-3465). An access
   * gate (ACA-4005, CTO 3 Dec): GUARDED by default in every environment, production included. No stored
   * row asks for the reason, and so does a store that cannot be read (fail closed); a stored global OFF
   * is the only kill switch (a read without a reason is then answered as before, and a picked reason is
   * still logged). Global only.
   */
  "care.medicalReadReason": {
    label: "Medical read reason: staff pick why they open a child's medical profile",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The from-18 rule for the Footbar data-sharing consent (ACA-2674;
   * `services/academorix/wearables/src/modules/wearables/access/consent-giver.policy.ts`). With it on,
   * `connectFootbar` records the "Share Footbar data with <academy>" consent only from the person
   * the athlete's age says decides: the athlete themself from 18 (`wearables_adult_athlete_decides`
   * for anyone else), a guardian under 18 (`wearables_guardian_decides` for staff, coaches or the
   * child); an adult athlete may then connect and disconnect their own Footbar, and the connection
   * view's `canConnect` / `blockedReason` say who decides. Off, or a store that cannot be read, and
   * everything stays as before: whoever holds `wearables.connect` records it. On in development
   * and staging; OFF in production (HIGH: consent, FIG-88 ship-first rule) until its staging run,
   * then a Platform Operator turns it on. Global only.
   */
  "wearables.footbarConsentFromEighteen": {
    label: "Footbar consent: from 18 only the athlete gives it",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The Footbar webhook's hardened intake (ACA-2952, HIGH; `services/academorix/wearables/src/modules/
   * wearables/functions/webhook-auth.function.ts`). Footbar offers no signed webhooks and publishes
   * no source IP ranges (developer guide, checked 1 Dec 2026), so with it on: the path token
   * `FootbarWebhookPathToken` may hold a rotation pair `<new>,<old>` (both accepted, compared in
   * constant time) and a value under 32 characters counts as unset; an event outside the replay
   * window (older than 24 h, or 5 min ahead) is acked and dropped; dedupe keys expire after 8 days;
   * each client network is rate limited (every request, and wrong tokens on their own). Off, the
   * intake is as before: one token compared whole, no window, no limit. A flag store that can't
   * be read keeps the last answer. On in development and staging; OFF in production until it is
   * verified there, then a Platform Operator turns it on. Global only.
   */
  "wearables.webhookAuthV2": {
    label: "Footbar webhook: token rotation, replay window and rate limits",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Guardian attestation (ACA-2550, Legal v2.2 T04; `services/academorix/people/src/modules/athletes/actions/guardian-attestation.ts`):
   * a guardian states they are 18 or older and the child's parent or legal guardian, or act with
   * that person's authority (`GUARDIAN_ATTESTATION_TEXT`, `@academorix/domain`), before asking for a
   * place in the family app or on the public link, and before accepting a family invite. On, a
   * request without it is refused; off, nothing is refused. A valid attestation is stored as
   * evidence (who, when, text version) whatever this says. OFF everywhere until the apps show the
   * attestation step (owner law, FIG-88 30 Nov: HIGH items ship with their flag off; turning it on
   * before the apps send it would refuse every registration), then on in staging, then production by
   * a Platform Operator. Read per request by people; a read that fails keeps the last value read,
   * else off. Global only.
   */
  "people.guardianAttestation": {
    label: "Guardians confirm they are 18+ and can act for the child",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Live Boards (spec 047 Phase 2): Coach Studio boards co-edited over `/studio/sync`. On in
   * every environment from launch (owner decision 2026-11-14); a Platform Operator can turn it off
   * for one academy. With it off, boards open single-editor.
   */
  "collaboration.liveBoards": {
    label: "Live Boards (co-editing)",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Studio props (row 12.25): the Props tab in a Coach Studio board, which makes a prop (kit,
   * ball, cones, trophy) from a picture of an object. Only the local fake provider exists, so it
   * is on in development and staging and off in production until the owner picks an image-to-3D
   * provider (the fake returns a placeholder model, not the object in the picture); a Platform
   * Operator can turn it on for one academy. With it off the tab is hidden.
   */
  "studio.props": {
    label: "Coach Studio props",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Take payment in the mobile Desk tab (row 15.50, spec 054 wave 2): record a cash or
   * card-terminal payment against an invoice, or start a product order, from the staff app. Money
   * moves, so it was held until the desk flow was signed off on a device; on in every environment
   * from launch (owner decision 2026-11-14), and a Platform Operator can turn it off for one
   * academy. The server still
   * decides every payment (`payments.record_desk`, the cashier's open till).
   */
  /**
   * L-C1 (ACA-1452): the reception screen's read for the front desk (today's sessions, today's
   * scores, the academy's pinned notices), with no child's name and no counts for a team under 9.
   * The screen itself waits for its board (design first). Off everywhere: the read answers
   * `not_found` until an operator turns it on for one academy.
   */
  "frontDesk.receptionScreen": offEverywhere("Front desk: reception screen", true),
  "frontDesk.mobilePayments": {
    label: "Front desk: take payment in the app",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Desk hardware (ACA-2792): the academy's Ops switch per device, read by the desktop app's Electron main process
   * (`apps/desktop/src/peripherals`, through `GET /me/config`) and later by the tablet. A device works only while its
   * switch here and the desk's own setting are both on; otherwise every call refuses and no device is reached. Off in
   * every environment, development included, until a Platform Operator turns it on for one academy; never in an all-on
   * list. No customer display switch yet: that device has no driver.
   */
  "peripherals.barcodeScanner": offEverywhere("Desk hardware: barcode and QR scanner", true),
  "peripherals.receiptPrinter": offEverywhere("Desk hardware: receipt printer", true),
  "peripherals.cashDrawer": offEverywhere("Desk hardware: cash drawer", true),
  "peripherals.labelPrinter": offEverywhere("Desk hardware: label printer", true),
  /**
   * The card terminal (ACA-2792 wave h5): Stripe Terminal on the staff app, a Bluetooth reader or Tap to Pay on the
   * phone. Read twice: by commerce (`services/pay/commerce/src/modules/commerce/actions/terminal.ts`), which refuses a connection token, the
   * reader's location and a card-present payment while it is off, and by the mobile app's desk hardware home, which
   * keeps the card terminal port refusing. Off in every environment until a Platform Operator turns it on for one
   * academy; never in an all-on list. Even when on, commerce refuses while Stripe does not offer Terminal in the
   * academy's Stripe account country (`stripeTerminalAvailability`, domain): today neither the UAE nor Qatar.
   */
  "peripherals.cardTerminal": offEverywhere("Desk hardware: card terminal (Stripe Terminal)", true),
  /**
   * Income from the venue (wave 6, docs: WAVE-6-VENUE-INCOME-BRIEF): a space's ending (book and pay now, ask for a
   * quote, we will contact you), hire extras and quotes (QT-year-number) with their money rules. Money and a
   * hirer's contact details are involved, so it is off everywhere until the owner launches Hire. Off: every
   * hire-income endpoint answers `not_found` and nothing is stored.
   */
  "facilities.hireIncome": offEverywhere("Venue income: hire endings, extras and quotes", true),
  /**
   * The virtual tour of a venue on the academy's website (LV9, ACA-1496): a manager chooses which spaces of the
   * venue's published plan the website shows, and whether the map pin is shown. Places only, never a person. Off
   * everywhere until the tour block of the website (and its board) ships: every tour endpoint answers `not_found`
   * and the website gets no tour. A Platform Operator turns it on for one academy with a tenant override.
   */
  "facilities.venueTour": offEverywhere("Venue: virtual tour on the academy's website", true),
  /**
   * Camera planning on the venue plan (LV13, ACA-1499): staff place planned cameras on a venue's published plan (the
   * spot, the height, the direction, the lens and the space each is meant for) and see how much of each space they
   * would see. Planning only: nothing records, nothing connects. Off everywhere until the Venue app's camera screens
   * ship (ACA-2653): every camera-plan endpoint answers `not_found` and nothing is stored. A Platform Operator turns
   * it on for one academy with a tenant override.
   */
  "facilities.cameraPlan": offEverywhere("Venue: camera planning on the plan", true),
  /**
   * Refundable deposits on facility hires (row 2.34): a priced space may carry a deposit that is
   * charged with the hire's order and later refunded to the hirer's wallet or kept. Money moves,
   * so it was held until the owner signed the flow off; on in every environment from launch (owner
   * decision 2026-11-14), and a Platform Operator can turn it off for one academy. With it off no hire carries a
   * deposit (the server ignores a space's deposit) and the deposit field is hidden.
   */
  "facilities.hireDeposits": {
    label: "Facility hires: refundable deposits",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Use and money by space with off-peak price suggestions (ACA-1495, LV8): use and hire income per space over time,
   * and off-peak price suggestions a manager proposes and ANOTHER manager approves (a suggestion never applies
   * itself). Money is involved, so it is off everywhere until the owner launches it, and it also needs the `payments`
   * money module (ACA-2235). Off: every endpoint answers `not_found` and nothing is stored.
   */
  "facilities.spaceMoney": offEverywhere(
    "Venue: use and money by space, off-peak price suggestions",
    true,
  ),
  /**
   * Events and parties packages (ACA-1498, LV12): a packaged event or party (spaces, a set length, extras included)
   * sold through the one quote flow, its refundable deposit and a guest pay link. Money is involved, so it is off
   * everywhere until the owner launches it; it also needs `facilities.hireIncome` and the `payments` money module
   * (ACA-2235). Off: every endpoint answers `not_found` and nothing is stored.
   */
  "facilities.eventPackages": offEverywhere("Venue: events and parties packages", true),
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
   * Platform-wide kill switch for Academorix AI (apps/academorix/docs/src/internal/standards/ai.md §2.12, AI phase 0): with it off, the
   * engine (`services/platform/ai`) refuses every call before any provider is contacted, for
   * every academy, whatever its own Settings → AI switch says. On by default in development and
   * staging (which covers `staging-aws` and previews), and ON in production from day 1 (owner
   * decision 2026-11-25, "enable all ai day 1", relayed by the CTO). The server picks the catalogue environment by Encore environment type and by name
   * (`flagEnvFor`, `selectEnvName`: `prod`, `production-aws`, `production` read production). It fails
   * closed: the engine trusts it only when read from the flag store (`flagOnFromStore`), so an
   * unreadable store never switches AI on from this default. A Platform Operator flips it with a
   * global override (operator app → Flags,
   * `PUT /support/operator/flags` → config `setFlagOverride`; second factor, reason required,
   * audited), no deploy. An academy cannot override it (its own switch is `ai_settings.enabled`,
   * plus the accepted AI notice and each child's AI consent).
   */
  "ai.engine": {
    label: "Academorix AI (platform)",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The model each tier runs on Amazon Bedrock (ACA-2616, owner's final call 28 Nov 2026): `deep`
   * (Opus-class planning and agentic loops), `main` (Sonnet-class: the assistant chat and help),
   * `fast` (Haiku-class: summaries, labels, classification, short translations), and `vision`
   * (Idris r2: any call that carries an image, whatever its capability; Kimi K2.5 only, the one
   * allow-listed model that takes images). Which capability runs on which text tier is code
   * (services/platform/ai/src/modules/ai/functions/routing.function.ts `TIER_MAP`). Each value must be on
   * its tier's allow-list (bedrock-offers.ts `MODEL_TIER_ALLOW`), so the Ops selector offers those
   * only; empty means the tier's default. The server also refuses a model with no offer (so no
   * price) in the Region in effect, at the Ops write and on every call. Global only. Replaces
   * `ai.bedrock.model` (→ `ai.model.main`) and `ai.bedrock.smallModel` (→ `ai.model.fast`); a value
   * stored under the old keys is carried over by `LEGACY_FLAG_MOVES`.
   */
  ...tierFlags(),
  /**
   * The Amazon Bedrock Region (owner decision 2026-11-12: eu-north-1, Stockholm, the default in
   * every environment). GLM-5 is In-Region only (no geo or global profile), so this is where
   * every Bedrock request is processed. The values are the Regions of the allow-list
   * (bedrock-offers.ts `BEDROCK_REGIONS`): any other value is refused here and on the server, and
   * the server also refuses a model not offered in the Region. Recorded on each `ai_usage` row.
   * Global only.
   */
  "ai.bedrock.region": {
    label: "Academorix AI: Bedrock Region (allow-listed Regions only)",
    kind: "capability",
    type: "string",
    default: { development: "eu-north-1", staging: "eu-north-1", production: "eu-north-1" },
    format: { kind: "enum", values: BEDROCK_REGIONS, allowEmpty: true },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The platform's AI provider: "anthropic" (the Claude API, in the United States) or "bedrock"
   * (Amazon Bedrock, eu-north-1). Owner decision, 2 Dec 2026 (ACA-2554, FIG-88): Claude models are
   * not available to us on Bedrock, so the Claude API is the default in every environment and
   * Bedrock stays a mapped fallback route (the tier map applies to both providers, routing.ts;
   * the cross-provider fallback, `ai.fallback.crossProvider`). Before it, Bedrock was the default
   * (ACA-2892, 30 Nov 2026). Used by academies whose Settings → AI says "Platform default", and
   * only while `ai.provider.bedrock` is on. A call with athlete data never follows this route to
   * the Claude API: it runs on Bedrock (or is refused while Bedrock is off), and only an academy
   * that chose the Claude API itself has it run there, and only while
   * `ai.provider.anthropicAthleteData` is on
   * (services/platform/ai/src/modules/provider/functions/provider-policy.function.ts). Read per
   * call, so switching needs no deploy. Global only.
   */
  "ai.provider.default": {
    label: "Academorix AI: platform provider (anthropic | bedrock)",
    kind: "capability",
    type: "string",
    default: { development: "anthropic", staging: "anthropic", production: "anthropic" },
    format: { kind: "enum", values: ["anthropic", "bedrock"] },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Per-capability provider overrides, a JSON object of AI capability → provider, e.g.
   * {"assistant.web":"anthropic","coach.brief":"bedrock"}. Beats the academy's choice and the
   * platform default; ignored entirely while `ai.provider.bedrock` is off. Bad JSON or an unknown
   * provider is ignored entry by entry. Empty = none. Global only.
   */
  "ai.provider.byCapability": {
    label: "Academorix AI: provider per capability (JSON)",
    kind: "capability",
    type: "string",
    default: { development: "", staging: "", production: "" },
    format: {
      kind: "json-map",
      keyPattern: "^[a-z][a-z0-9.-]{1,59}$",
      values: ["anthropic", "bedrock"],
      max: 50,
      maxLength: 4000,
      example: '{"assistant.web":"anthropic"}',
    },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The master gate for athlete data on the Claude API (ACA-2554; CTO ruling 2 Dec 2026, FIG-88).
   * Off: a call with athlete data never goes to the Claude API, whatever the academy picked in
   * Settings → AI and whatever an operator route says: it runs on the Bedrock (non-Claude) models
   * of the model map, or is refused while Bedrock is off, with no retry and no fallback to the
   * Claude API. On: an academy that chose the Claude API itself has its athlete-data calls run
   * there (and Bedrock is their fallback); an academy on the platform default or on Amazon Bedrock
   * still never has athlete data sent there. The academy's choice always steers calls without
   * athlete data. HIGH (athlete data, children): ON in production since 9 Dec 2026 by the owner's
   * decision, before counsel's written approval of Anthropic's standard retention and no-training
   * terms (ACA-2554; counsel reviews after); academies no longer choose a provider, so this gate is
   * the only condition (ACA-4070). On in staging, development and `encore test`. Read
   * from the flag store only (an unreadable store reads as off, provider-policy.ts
   * `flagOnFromStore`). Console Settings → AI reads it to say athlete data stays on the in-region
   * models while it is off. Global only.
   */
  "ai.provider.anthropicAthleteData": {
    label: "Academorix AI: athlete data may use the Claude API",
    kind: "capability",
    type: "boolean",
    // ON in production since 9 Dec 2026 (owner, ACA-4070 / ACA-2554): live before counsel's written
    // sign-off, counsel reviews after. A global OFF stops athlete data going to the Claude API.
    default: { development: true, staging: true, production: true },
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
   * assessment revised first). Global only; off everywhere. An attestation (ACA-2587,
   * `ATTESTATIONS` in attestations.ts): switched on only with the statement version confirmed,
   * recorded with the operator and the time, and read off once that version is no longer in force.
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
    format: {
      kind: "pattern",
      pattern: ANTHROPIC_MODEL_ID,
      example: "claude-sonnet-5-5",
      allowEmpty: true,
    },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The assistant's tool-calling agent (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md, item 1): the
   * console / mobile chat answers through read tools as the caller, the question picker
   * (`ask_user`), answer blocks and approved writes, over chat protocol v2. Off: the chat keeps
   * its single-answer path (v1). Tenant-overridable so an operator can pilot one academy.
   */
  "ai.agent": {
    label: "Academorix AI: assistant agent (tools, questions, answer blocks)",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: true, production: true },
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
   * Off in production: HELD by the CTO on 2026-11-25 pending the owner (the coach-note write tool
   * sends through messaging); the read-only agent is on from day 1.
   */
  "ai.agent.writeTools": {
    label: "Academorix AI: assistant actions with approval",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: true, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Saved assistant conversations (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md, item 6): the
   * chat agent (protocol v2) keeps each conversation as the person's own thread (question,
   * checked answer, blocks, the question picker's asks and answers), 90 days after its last
   * message; the console / mobile list them ("+ New chat", rename, delete). Off: nothing is
   * stored, the thread list is empty and the chat keeps its history on the client as before.
   */
  "ai.threads": {
    label: "Academorix AI: saved conversations",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: true, production: true },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Help answers (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 7): a how-to question to the
   * assistant agent carries the public in-product help (en / ar / ru) as a reference block the
   * engine marks for the prompt cache. Off: nothing is added. Tenant-overridable for a pilot.
   */
  "ai.helpDocs": {
    label: "Academorix AI: answers from the help",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: true, production: true },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Scheduled AI workflows (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 9): the coach
   * morning brief (04:00 UTC) for staff who opted in. Off: nothing is read and no model is called
   * for the academy; opting in is refused. Off in production until the owner signs
   * the AI agent addendum, which also asks for a security review of identity's member AuthData
   * (C10, no sign-off recorded); on in staging. HELD by the CTO on 2026-11-25 (the scheduled jobs
   * act as a member) while the rest of "enable all ai day 1" went on.
   */
  "ai.workflows.coachBrief": {
    label: "Academorix AI: coach morning brief",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: true, production: false },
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
    default: { development: false, staging: true, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Model routing (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 8; tiers since ACA-2616):
   * on Bedrock, a capability mapped to the deep or fast tier runs on `ai.model.deep` /
   * `ai.model.fast`; on the Claude API, short tasks a product marks `tier: "small"` (a saved
   * conversation's title) run on `ai.anthropic.smallModel`. Off: every call runs on the main model
   * exactly as before, and the assistant makes no title call at all. Global only.
   */
  "ai.routing.smallModel": {
    label: "Academorix AI: deep and fast model tiers (off = main model for everything)",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: true, production: true },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The provider fallback across providers (AI-D9; switch since ACA-2616 r3): on, a call that failed
   * on the provider's side (timeout, overload, 5xx) may run once more on the other provider (Amazon
   * Bedrock ↔ the Claude API), only where the legal text in force names it and the academy's AI
   * consent holds. Off: a call never moves between the two providers; the Bedrock model fallback
   * inside one provider and tier still runs. On by default (today's behaviour). Global only; set on
   * Ops → Flags through the audited flag door (a reason, a fresh second factor, config's history).
   */
  "ai.fallback.crossProvider": {
    label: "Academorix AI: fall back across providers (Bedrock ↔ Claude API)",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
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
   * Prompt caching on the assistant's model steps (item 8): the engine marks the stable prefix
   * (tool definitions, instructions, the help block, the conversation so far) for the provider's
   * cache; cache reads count at a tenth in a question's token budget. Off: nothing is marked and
   * the request bytes are exactly as before. Global only.
   */
  "ai.promptCaching": {
    label: "Academorix AI: prompt caching",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: true, production: true },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Web search in the assistant (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 11): a person
   * can ask a question "on the web". That question runs in the no-record mode: only the question
   * goes to the model (no academy records, no earlier messages, no tools that read or change
   * anything), the Claude API's web search / fetch open only the domains below, and the answer
   * shows its sources. Off: the web choice is ignored (the question is answered as usual) and the
   * engine refuses a web step. Tenant-overridable for a pilot. Claude API only: with Bedrock in
   * effect the web choice is hidden and a web step answers "not available with this AI provider".
   * On in staging only, with the seeded domains below; off in production (CTO ruling 27 Nov: the
   * day-1 AI decision does not move web search to production).
   */
  "ai.webSearch": {
    label: "Academorix AI: web search (no academy records)",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: true, production: false },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * The public domains web search may open, a comma list ("fifa.com, uefa.com"). Empty = web
   * search stays off even with `ai.webSearch` on. Plain hostnames only (no scheme, path, IP or
   * localhost; anything else is ignored), at most 20. Global only, editable by operators. Seeded
   * with the rule-makers' and federations' sites (ACA-1423, AI-D25: the CTO's decision of 26 Nov on
   * the owner's "apply all recommendations"); web questions still run in the no-record mode only.
   */
  "ai.webSearch.allowedDomains": {
    label: "Academorix AI: web search domains (comma list)",
    kind: "capability",
    type: "string",
    default: {
      development: WEB_SEARCH_SEED_DOMAINS,
      staging: WEB_SEARCH_SEED_DOMAINS,
      production: WEB_SEARCH_SEED_DOMAINS,
    },
    format: { kind: "domains", max: 20 },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Coach Studio proposals from the assistant (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item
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
    default: { development: false, staging: true, production: true },
    tenantOverridable: true,
    userOverridable: false,
  },
  /*
   * --- AI phase 4, Match Day, auto stories and video (cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md
   * §§4–17). Registered together (slice s1-foundations) so the operator flags screen lists them
   * before the slices that read them land. Owner decision 2026-11-14: on from launch ("onFromLaunch"),
   * except the ones kept dark (`ai.publicHelp`: unauthenticated; `billing.packs.video`) and the
   * ones that are on in staging
   * only: the video family (the runner is the fake, so production would show made-up analysis),
   * `stories.auto`, `ai.webSearch` and `studio.layout.v2` (ACA-1439: production after the v1/v2
   * board-parity check). Owner decision 2026-11-25 ("enable all ai day 1"): the AI addendum's
   * section 3 flags are on in production from day 1 too, except the ones the CTO held for the
   * owner the same day (the scheduled workflows, the agent's write tools, operator assist) and
   * web search (CTO ruling 27 Nov). Owner decision 2026-11-28 (all on, FIG-88): `ai.publicHelp`
   * is on in staging and production under its 200 credits a day cap;
   * "global" means an academy can't turn it on for itself. The assistant's
   * availability answer (`GET /assistant/availability` `features`) reads the ones a client needs
   * to show an entry point; the rest are read by the owning service when its slice lands
   * (services/platform/config/src/__tests__/catalog-coverage.test.ts reserves them until then).
   */
  /**
   * Credits priced from tokens × model price (ADR 0038, cbc6fc6270:docs/plans/ai-credits-proposal.md) instead
   * of one per answer. An operator may turn it on for one academy first (tenant layer; only
   * operators write overrides), then globally.
   * On from launch (owner approval 27 Nov, relayed by the CTO; logged on FIG-88): the per-member
   * cap (`ai.credits.memberCap`, 150), the 80% / 100% alerts and the 100% pause apply. Development
   * starts it off, as every `onFromLaunch` flag, so a local backend keeps the legacy count.
   */
  "ai.credits.tokenPriced": onFromLaunch("Academorix AI: credits priced from tokens", true),
  /**
   * The platform's AI spend ceiling a calendar month (UTC), in micro-US$ of provider cost, across
   * every academy and the platform buckets (services/platform/ai/src/modules/ai/services/budget.service.ts). Reached: every new
   * question answers resource_exhausted `ai_monthly_budget_reached` until the 1st; a question
   * already under way finishes. Operators get a log alert at 80% and 100%. 0 = no ceiling.
   * Production US$200 (200,000,000; CTO 2026-11-25, the owner's Anthropic workspace limit). Global.
   */
  "ai.budget.monthlyCapMicros": {
    label: "Academorix AI: platform spend a month (micro-US$, 0 = no ceiling)",
    kind: "capability",
    type: "number",
    default: { development: 0, staging: 0, production: 200_000_000 },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Capabilities switched off, a comma list of AI capability keys ("studio,webSearch"). The
   * operator's per-capability kill switch (§11); an academy can narrow it further. Empty = none.
   */
  "ai.capabilities.off": {
    label: "Academorix AI: capabilities switched off (comma list)",
    kind: "capability",
    type: "string",
    default: { development: "", staging: "", production: "" },
    format: { kind: "list", itemPattern: CAPABILITY_KEY, max: 50, example: "studio,assistant.web" },
    tenantOverridable: true,
    userOverridable: false,
  },
  /** The Sidekick settings drawer (gear → tone, length, language, permissions; §4, §14). */
  "ai.sidekick.settings": onFromLaunch("Academorix AI: Sidekick settings", true),
  /** Answer preferences the person sets (tone, length, language; never inferred; §4). */
  "ai.preferences": onFromLaunch("Academorix AI: answer preferences", true),
  /** "Let AI draft this" hints on tasks and notifications (§5): in-app only, capped per person. */
  "ai.hints": onFromLaunch("Academorix AI: hints on tasks", true),
  /** Dictation in the mobile composer (on-device speech to text; only text is sent; §4). */
  "ai.dictation": onFromLaunch("Academorix AI: dictation (on device)", true),
  /** "What Academorix AI may do for me" (§14): presets and areas that only narrow the agent. */
  "ai.permissions": onFromLaunch("Academorix AI: AI permissions", true),
  /** The consent screen and Connected apps list before a guardian connects an outside assistant (§14). */
  "ai.connectors.consent": onFromLaunch("Academorix AI: outside assistant consent", true),
  /**
   * The OAuth 2.1 authorization server on the sign-in host (ACA-2714, services/id/identity/src/modules/identity/actions/oauth):
   * Claude, ChatGPT, Cursor and Codex connect through a consent screen instead of a pasted token.
   * Off in every environment and out of every all-on list; staging turns it on for the demo academy
   * only (a tenant override). Production waits for the switch-on gates (Oryx live, legal v1.0.2,
   * the role-gate fixes, the privacy sign-off). Read on every use of a grant: off = every code,
   * token and refresh for that academy is refused at once (threat model R-6).
   */
  "ai.oauth": offEverywhere("Academorix AI: outside assistants connect with OAuth", true),
  /**
   * The MCP server for outside assistants at mcp.<apex>/mcp (ACA-2725,
   * services/academorix/assistant/src/modules/ai_consent/functions/mcp): Claude, ChatGPT, Cursor and Codex call every role's tools
   * with an OAuth token for that resource. Off in every environment and out of every all-on list;
   * staging turns it on for the demo academy only (a tenant override). Production also stays dark
   * in code (`MCP_SERVER_ON`) until the switch-on gates (Oryx live, legal v1.0.2, the role-gate
   * fixes, the privacy sign-off). Read on every message: off = 403 for that academy at once.
   */
  "ai.mcp.server": offEverywhere("Academorix AI: MCP server for outside assistants", true),
  /**
   * Cards inside outside assistants (ACA-2727, services/academorix/assistant/src/modules/ai_consent/functions/mcp/apps): tools that
   * opt in name a ui:// resource (MCP Apps), and Claude and ChatGPT draw the tool's answer as a
   * card built from the Stackra UI parts (KPIs, table, chart, approval preview). Needs
   * `ai.mcp.server` too. Off in every environment and out of every all-on list; staging turns it
   * on for the demo academy only. Off: no tool names a card, resources/list is empty and
   * resources/read refuses, at once.
   */
  "ai.mcp.apps": offEverywhere("Academorix AI: cards inside outside assistants (MCP Apps)", true),
  /**
   * The academy admin's AI policies (ACA-2744) and where AI data goes (ACA-2747,
   * services/academorix/assistant/src/modules/ai_consent/functions/policy/residency-api.ts: the data-flow view and the chat channel
   * provider records). Off in every environment and out of every all-on list; staging turns it on
   * for the demo academy only. The residency CHECK is never behind this flag.
   */
  "ai.policies": offEverywhere("Academorix AI: AI policies and where AI data goes", true),
  /**
   * The academy's ceiling for each assistant chat channel and the morning brief (ACA-2755,
   * services/academorix/assistant/src/modules/ai_consent/functions/consent-channels-rule.ts `CHANNEL_FLAG`): with the academy's AI
   * switch, a member may switch the channel on for themself only while its flag is on, and nothing
   * goes to the channel while it is off. Off in every environment and out of every all-on list;
   * staging turns them on for the demo academy only. Switching off, STOP and unlink never need
   * a flag.
   */
  "ai.channels.whatsapp": offEverywhere("Academorix AI: the Assistant on WhatsApp", true),
  "ai.channels.telegram": offEverywhere("Academorix AI: the Assistant on Telegram", true),
  "ai.channels.email": offEverywhere("Academorix AI: the Assistant by email", true),
  "ai.channels.apple": offEverywhere("Academorix AI: the Assistant on Apple Messages", true),
  "ai.morningBrief": offEverywhere("Academorix AI: the morning brief", true),
  /**
   * Connector grants v2 for staff (ACA-2716, services/academorix/assistant/src/modules/ai_consent/functions/connectors): coaches,
   * owners and admins, finance and front desk may connect an outside assistant with the staff area
   * scopes (attendance.write, people.read, finance.read, finance.remind, reports.read,
   * drafts.write). Needs this flag AND the academy owner's own switch (off by default). Off in every
   * environment and out of every all-on list; staging turns it on for the demo academy only.
   * Production waits for the switch-on gates. Read on every use: off = every staff scope stops.
   */
  "ai.connectors.staff": offEverywhere("Academorix AI: staff connect outside assistants", true),
  /**
   * Approvals the model can't fake (ACA-2723, services/academorix/assistant/src/modules/ai_consent/functions/approvals/outside-*): a
   * write an outside assistant previews opens one pending approval bound to that exact preview; the
   * person approves it in Academorix (console `/ai/approvals`, the app's Approvals screen, opened
   * from the "waiting for your approval" push) or, where the academy's `ai.approvals.mode` allows
   * it, in the host's MCP elicitation form. Off = outside writes stay at the preview, exactly as
   * before. Off in every environment and out of every all-on list; staging turns it on for the demo
   * academy only. Production waits for the switch-on gates.
   */
  "ai.approvals.outside": offEverywhere("Academorix AI: approvals for outside assistants", true),
  /**
   * Generated AI tools (ACA-2721, services/academorix/assistant/src/modules/agent/functions/generated.ts): the
   * catalogue actions the safety lines allow (L0-L1 reads, L2 acts behind the person's approval),
   * each with an output allow-list and an eval case. With this flag on an academy still offers none
   * until its owner or admin switches each tool on (tenant setting `ai.tools.generated.on`, empty
   * by default). Off in every environment and out of every all-on list; staging turns it on for the
   * demo academy only (a tenant override). Production waits for the switch-on gates (Oryx live,
   * legal v1.0.2, the role-gate fixes, the privacy sign-off). Read on every use: off = no generated
   * tool is offered or runs anywhere (threat model R-6).
   */
  "ai.tools.generated": offEverywhere("Academorix AI: tools generated from the catalogue", true),
  /** Persona additions (§2, phase 4 column): one switch per persona. */
  "ai.personas.coach": onFromLaunch("Academorix AI: coach additions (phase 4)", true),
  "ai.personas.family": onFromLaunch("Academorix AI: family additions (phase 4)", true),
  "ai.personas.athlete": onFromLaunch("Academorix AI: adult athlete additions (phase 4)", true),
  "ai.personas.owner": onFromLaunch("Academorix AI: owner / admin additions (phase 4)", true),
  "ai.personas.finance": onFromLaunch("Academorix AI: finance / front desk additions", true),
  /**
   * The front desk persona (ACA-2722): today's sessions, trials, the check-in list, booking a
   * trial and registering a lead. Every tool it adds is in the role tool set, so it also needs
   * `ai.tools.roleSet`. Off in every environment and out of every all-on list.
   */
  "ai.personas.frontdesk": offEverywhere("Academorix AI: front desk additions", true),
  /**
   * The hand-written role tool set (ACA-2722, plan ai-surface §5): the owner / admin, front desk,
   * finance and coach tools it adds, each also behind its persona's flag. Off in every environment
   * and out of every all-on list; staging turns it on for the demo academy only (a tenant
   * override). Production waits for the AI day-1 switch-on gates (Oryx live, legal v1.0.2, the
   * role-gate fixes, the privacy sign-off). Read on every question: off = none of its tools.
   */
  "ai.tools.roleSet": offEverywhere("Academorix AI: the hand-written role tool set", true),
  /** Term report drafts as a scheduled batch with "Ready to review" (§11; plan item 9). */
  "ai.workflows.termReports": onInStagingOnly("Academorix AI: term report drafts", true),
  /** Operator assist: ticket triage and academy health from roll-ups (counts only). Global. */
  "ai.operator.assist": onInStagingOnly("Academorix AI: operator assist", false),
  /**
   * ACA-2896 (HIGH, CTO 30 Nov 2026): before support ticket triage and the Ops assistant call an
   * AI provider, names, e-mail addresses, phone numbers and person ids (`ath_`, `per_`, `usr_` …)
   * are replaced with placeholders (@academorix/domain `peopleRedactor`), put back on the server
   * only for display. On, a redacted call may run on the Claude API when Amazon Bedrock is off;
   * off, the call runs on Bedrock or is refused (`ai_platform_people_text_needs_bedrock`), so a
   * child's plain name never reaches the Claude API. On in development and staging; off in
   * production until the test track verifies it. Global only.
   */
  "support.ai.redaction": {
    label: "Support AI: remove people's details before a model call",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The public website's help chat over public docs only. Global. On in staging and production
   * (owner decision 28 Nov 2026, all on, FIG-88: the CTO lifts his 27 Nov hold), capped by
   * `ai.publicHelp.dailyCapCredits` (200 credits a day for all visitors together). Development
   * keeps it off, so a local backend and `encore test` start from the flag off and a test turns it
   * on. An operator can still switch it off globally.
   */
  "ai.publicHelp": onFromLaunch("Academorix AI: public help chat", false),
  /**
   * The public help chat's cost cap: credits (US$0.01 of provider cost each) a UTC day, for every
   * visitor together (services/platform/ai/src/modules/ai/services/budget.service.ts `assertPublicDailyCap`, checked before every
   * public-bucket model call). Reached: every public question answers resource_exhausted until
   * 00:00 UTC. 0 = no public question reaches a model. On top of the per visitor limit (10 an
   * hour) and the bucket's 600 an hour. Global only. 200 everywhere (owner decision 28 Nov 2026,
   * FIG-88, with `ai.publicHelp` on).
   */
  "ai.publicHelp.dailyCapCredits": {
    label: "Academorix AI: public help chat credits a day, all visitors (0 = none)",
    kind: "capability",
    type: "number",
    default: { development: 200, staging: 200, production: 200 },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The Help Centre Assistant on help.academorix.com (ACA-2732, services/academorix/assistant/
   * docs-help.ts): answers from the public Help Centre articles only and cites them, with no
   * sign-in. It also needs `ai.publicHelp` on, and spends from that chat's daily cap. Off in every
   * environment and out of every all-on list: production waits for the AI day-1 switch-on gates
   * (Oryx live, legal v1.0.2, the role-gate fixes, the privacy sign-off). Global only.
   */
  "ai.publicHelp.docs": offEverywhere("Academorix AI: the Help Centre Assistant", false),
  /**
   * Cloudflare Turnstile on the public AI (ACA-2952 wave f1; services/academorix/assistant/
   * public-turnstile.ts): while on, `POST /assistant/public/help` and `POST /assistant/public/docs-help`
   * need a Turnstile token (actions `public-help`, `docs-help`), checked before the per-visitor
   * limit and any model call. FAIL CLOSED: a missing token, a failed check, another host or form, an
   * unreachable Cloudflare or an unset key refuse, and an unreadable flag counts as on. The status
   * endpoints hide the AI while a key is missing. Off in every environment (inert) until the CTO
   * has applied infra/cloudflare and the owner has placed `TurnstileSecretKey` and
   * `TurnstileSiteKey`. Global only.
   */
  "ai.publicHelp.turnstile": offEverywhere(
    "Academorix AI: the public AI asks for a Cloudflare Turnstile check",
    false,
  ),
  /**
   * The one switch for the editable price catalogue (website service, `catalogue-resolver.ts`):
   * OFF, billing, Stripe and the public catalogue read the code price book; ON, they read the
   * approved catalogue versions (the code stays the seed and the fallback). Global; one flag so a
   * site price and a charged price can never differ. Billing's readers (tenancy) take the stored
   * catalogue since ACA-1543: on in staging and production, where it changes nothing until an
   * operator imports a version (the import equals the code, proved by the parity test in
   * `billing-catalogue.test.ts`) and a second operator approves a change.
   */
  "billing.catalogue.fromRecord": onFromLaunch("Billing: price catalogue from the record", false),
  /** Client UI tools: AI drives the interface through a typed registry (ADR 0037, §6). */
  "ai.uiTools": onFromLaunch("Academorix AI: drives the interface (UI tools)", true),
  /** AI guides composed from guide anchors (§15; ADR 0037 addendum). */
  "ai.guides": onFromLaunch("Academorix AI: guides from anchors", true),
  /**
   * Attachments in the assistant chat (ACA-1513): up to five images or PDFs per question, uploaded
   * to the files service (`assistant_attachment`, scanned, private) and sent to the provider as a
   * two-minute signed link for that question's steps only; never a care-service or
   * special-category file, never on Bedrock. On in staging; production waits for the owner's go
   * (files from people, including children, reach the model; CTO risk label high).
   */
  "ai.attachments": onInStagingOnly("Academorix AI: attachments in chat", true),
  /**
   * The Coach Studio redesign (§13): the new header, tool rail, context bar and pitch. On in
   * staging now and off in production (ACA-1439, CTO decision 26 Nov): the AI Live Board
   * participant (`ai.studio.liveParticipant`) renders only in the v2 shell. Production goes to
   * `onFromLaunch` once the v1/v2 board-parity check passes.
   */
  "studio.layout.v2": onInStagingOnly("Coach Studio: new layout", true),
  /**
   * Academorix AI as a Live Board participant with its own draft layer (ADR 0039, §7). It renders
   * only in the v2 shell, so it follows `studio.layout.v2`: on in staging, production with it
   * (ACA-1439; CTO ruling 27 Nov keeps `studio.layout.v2` staging-only).
   */
  "ai.studio.liveParticipant": onInStagingOnly("Academorix AI: Live Board participant", true),
  /** A session plan drafted from goals on the Studio draft layer (§2 coach, §11). */
  "ai.studio.sessionDraft": onFromLaunch("Academorix AI: Studio session drafts", true),
  /** Match Day M1 (§16): the match event log, the source of truth for score and stats. */
  "match.eventLog": onFromLaunch("Match Day: event log", true),
  /** Match Day M1: live scoreboard for staff and the team's families. */
  "match.live": onFromLaunch("Match Day: live scoreboard", true),
  /** Match Day M1: opt-in goal push (no child's name to other families). */
  "match.goalPush": onFromLaunch("Match Day: goal push", true),
  /**
   * L-C1 (ACA-1452): a public live scoreboard link for one match. A coach or scorer makes an
   * unguessable, expiring, revocable link; the page shows the counts and the team names, never a
   * person (no name, id, card, substitution, injury or note), and no counts for a team under 9.
   * Needs `match.eventLog` and `match.live`. Off everywhere until an operator turns it on for one
   * academy: every link endpoint answers `not_found` and every link reads as unavailable.
   */
  "match.scoreboardLink": offEverywhere("Match Day: public live scoreboard link", true),
  /** Match Day M1: profiles and season stats update as events arrive. */
  "match.realtimeProfiles": onFromLaunch("Match Day: real-time profiles", true),
  /** Match Day M2: fair minutes per player with reminders (rules first). */
  "match.fairMinutes": onFromLaunch("Match Day: fair minutes", true),
  /** Match Day M2: AI half-time talk points from the events and the Studio plan. */
  "ai.match.halfTime": onFromLaunch("Academorix AI: half-time talk points", true),
  /** Match Day M2: AI match reports per role after full time (a coach approves). */
  "ai.match.reports": onFromLaunch("Academorix AI: match reports", true),
  /** Auto stories (§17): drafts from match moments, checked for photo consent, reviewed. */
  "stories.auto": onInStagingOnly("Stories: automatic drafts", true),
  /** AI captions on auto story drafts, in each family's language. */
  "ai.stories.captions": onFromLaunch("Academorix AI: story captions", true),
  /** Video analysis (phase 5a, ADR 0041): recorded match upload → analysis → coach review. */
  "video.analysis": onInStagingOnly("Video: match analysis", true),
  /*
   * --- The video runners, one flag per kind of work (ADR 0073). Each kind is switched on its own,
   * so turning match analysis real never makes a highlight, a skills clip or a trial day throw. All
   * are "fake" in every environment. An operator may override one for ONE academy (the Vision pilot,
   * ACA-2506, apps/academorix/docs/src/internal/runbooks/vision-pilot.md); never per member. "cloudrun" (the CPU Cloud Run job in
   * me-central1, Doha) is refused by the video service at selection unless
   * `video.privacy.assessmentSigned` is on (services/vision/video-analysis/src/modules/match_analysis/functions/runner-choice.function.ts).
   * "cloudrun-gpu" (the GPU Cloud Run job in europe-west4, the EU; ADR 0073 addendum, owner decision
   * 27 Nov 2026: storage stays in Doha, processing in the EU is always disclosed; it reads only the
   * face-blurred copy made in Doha first, ADR 0073 phase B) also needs
   * `video.privacy.gpuTransferAssessed`, which is global only: an academy override can never turn
   * the GPU on. Its US fallback job runs only while `video.gpu.usFallback` is on. "batch" is refused
   * by the service whatever the flag says (the Doha blur rule).
   */
  /**
   * Which video worker analyses a recorded match: "fake" (the local fake, the default everywhere),
   * "rfdetr" (the real RF-DETR + ByteTrack + PaddleOCR worker as a local subprocess: a developer
   * machine with the venv and weights only, refused anywhere else; ADR 0042), "batch" (the AWS
   * Batch seam of ADR 0045, superseded by ADR 0073; always refused: the Doha blur rule), "cloudrun"
   * (ADR 0073; refused until the video privacy assessment is signed) or "cloudrun-gpu" (the EU GPU
   * job; refused until the assessment is signed and the EU / US transfer assessed). Global default;
   * an operator may override it for one academy (the pilot).
   */
  "video.analysis.runner": {
    label: "Video: match analysis runner (fake | rfdetr | batch | cloudrun | cloudrun-gpu)",
    kind: "capability",
    type: "string",
    default: { development: "fake", staging: "fake", production: "fake" },
    format: { kind: "enum", values: ["fake", "rfdetr", "batch", "cloudrun", "cloudrun-gpu"] },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Which runner cuts highlight reels and clips (`video.highlights`): "fake" (placeholder bytes,
   * the default everywhere), "cloudrun" (ADR 0073; refused until the video privacy assessment
   * is signed) or "cloudrun-gpu" (the EU GPU job; also needs the transfer assessment). Global
   * default; an operator may override it for one academy (the pilot).
   */
  "video.highlights.runner": {
    label: "Video: highlights runner (fake | cloudrun | cloudrun-gpu)",
    kind: "capability",
    type: "string",
    default: { development: "fake", staging: "fake", production: "fake" },
    format: { kind: "enum", values: ["fake", "cloudrun", "cloudrun-gpu"] },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Which runner scores a skills challenge clip (`video.skillsChallenges`): "fake" (the domain's
   * deterministic result, the default everywhere), "cloudrun" (ADR 0073; refused until the video
   * privacy assessment is signed) or "cloudrun-gpu" (the EU GPU job; also needs the transfer
   * assessment). Global default; an operator may override it for one academy (the pilot).
   */
  "video.skills.runner": {
    label: "Video: skills runner (fake | cloudrun | cloudrun-gpu)",
    kind: "capability",
    type: "string",
    default: { development: "fake", staging: "fake", production: "fake" },
    format: { kind: "enum", values: ["fake", "cloudrun", "cloudrun-gpu"] },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Which runner analyses a trial day video and cuts its trialist clips (`video.trialDay`): "fake"
   * (the default everywhere), "cloudrun" (ADR 0073; refused until the video privacy assessment
   * is signed) or "cloudrun-gpu" (the EU GPU job; also needs the transfer assessment). The local
   * and batch runners never get a trial video. Global default; an operator may override it for
   * one academy (the pilot).
   */
  "video.trialDay.runner": {
    label: "Video: trial day runner (fake | cloudrun | cloudrun-gpu)",
    kind: "capability",
    type: "string",
    default: { development: "fake", staging: "fake", production: "fake" },
    format: { kind: "enum", values: ["fake", "cloudrun", "cloudrun-gpu"] },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Where a match video's bytes are stored (`services/platform/files/src/modules/video/services/video-storage.service.ts`): "fake"
   * (the local fake: parts in the private `care-files` bucket), "gcs" (the Doha bucket in GCP
   * me-central1, ADR 0073: one resumable upload session per video, short signed reads, keyless)
   * or "s3" (the superseded AWS me-central-1 bucket, refused everywhere; browser uploads in parts).
   * The cap is `VIDEO_MAX_UPLOAD_BYTES`, 8 GB, and 3 GB is the size the path is tested for. "fake"
   * in every environment. "gcs" or "s3" alone does nothing: it still refuses until
   * `video.privacy.assessmentSigned` is on and the environment has its bucket (and, for GCS, the
   * runtime identity on GCP and a bucket GCS reports in me-central1; apps/academorix/docs/src/internal/runbooks/video-storage.md).
   * Global.
   */
  "video.storage.provider": {
    label: "Video: storage (fake | gcs | s3)",
    kind: "capability",
    type: "string",
    default: { development: "fake", staging: "fake", production: "fake" },
    format: { kind: "enum", values: ["fake", "gcs", "s3"] },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Set only by a Platform Operator after the owner has signed the video privacy assessment
   * (`apps/academorix/docs/src/internal/policies/dpia-video-analysis.md`). Until then the real video bucket refuses every call,
   * whatever else is configured. Off in every environment; never per academy or per member. An
   * attestation (ACA-2587, `ATTESTATIONS` in attestations.ts): switched on only with the statement
   * version confirmed, recorded with the operator and the time, and read off once that version is
   * no longer in force.
   */
  "video.privacy.assessmentSigned": {
    label:
      "Video: privacy assessment signed (set only by an operator after the owner signs apps/academorix/docs/src/internal/policies/dpia-video-analysis.md)",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Set only by a Platform Operator after the owner and counsel have assessed processing video in
   * the EU (and, for the fallback, the US): the transfer section of
   * `apps/academorix/docs/src/internal/policies/dpia-video-analysis.md` (ADR 0073 addendum). Mirrors the infrastructure variable
   * `gpu_transfer_assessed`. Until then "cloudrun-gpu" is refused, even with the assessment signed.
   * Off in every environment; never per academy or per member.
   */
  "video.privacy.gpuTransferAssessed": {
    label:
      "Video: EU / US GPU processing assessed (set only by an operator after the owner signs the transfer section of apps/academorix/docs/src/internal/policies/dpia-video-analysis.md)",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The declared US fallback of the GPU job (us-central1): off = the EU job only. On = the US job is
   * used when the EU job refuses a run for capacity, or while the EU job isn't wired. Every result it
   * made says "Analysed on secure servers in the US". Off in every environment; global only.
   */
  "video.gpu.usFallback": {
    label: "Video: GPU analysis may fall back to the US job (us-central1)",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /** AI summaries from the structured video stats (per persona; consent gated). */
  "ai.video.summaries": onInStagingOnly("Academorix AI: video summaries", true),
  /*
   * --- The two AI allowances (owner decision 2026-11-12; AI scope wave 2, lane "allowances").
   * Sidekick credits (the token-priced credits behind `ai.credits.tokenPriced`) and Video
   * Analytics, metered in videos. `ai.video.allowance` is on from launch (it meters only a real runner; the fake is never metered); the credit-pack switches stay off; the contract figures are 0 (the
   * plan's allowance applies) until an operator sets one for one academy.
   */
  /** The Video Analytics allowance: the video service reserves / settles / gives back videos. */
  "ai.video.allowance": onFromLaunch("Video Analytics: monthly allowance in videos", true),
  /**
   * Sidekick credit packs (500 / 2,000 / 10,000) on sale; needs `ai.credits.tokenPriced` too. On
   * from day 1 (owner decision 2026-11-25): sold on the platform Stripe account, granted only by the
   * signed webhook for a paid session (services/platform/tenancy/src/modules/billing/actions/billing.action.ts). Nothing goes on sale
   * while `ai.credits.tokenPriced` is off (pack-offer.ts reads both; the answer packs stay on sale).
   */
  "billing.packs.sidekick": onFromLaunch("Billing: Sidekick credit packs on sale", true),
  /**
   * Video Analytics packs on sale. Off: video analysis is off in production (the runner is the
   * fake), so a pack would sell footage hours no academy can use.
   */
  "billing.packs.video": offEverywhere("Billing: Video Analytics packs on sale", true),
  /**
   * The Video Analytics packs' carve (ACA-2796): on → the packs are served by
   * services/vision/video-allowance (each academy's rows copied there once, on its first call),
   * tenancy's billing grants and reads there and tenancy's old internal names forward there; off →
   * tenancy serves them from its own tables, as before. Global only (where an academy's data
   * lives is not the academy's switch); read by tenancy, ai and video-allowance through
   * `config.platformCapabilityFlag` (`VIDEO_ALLOWANCE_CARVE_FLAG`, platform/service-kit/carve-flags.ts).
   * Off everywhere until the copy is checked on staging. FAILS CLOSED (ACA-3161,
   * `CARVE_FLAGS_FAIL_CLOSED` in ./flags.carves.ts): no copy-back yet, so config refuses to turn it
   * on and reads it off whatever a default or override says; once on, an OFF write is refused.
   */
  "carve.video_allowance.enabled": offEverywhere(
    "Carve: Video Analytics packs served by video-allowance",
    false,
  ),
  /**
   * Payroll's carve (ACA-2800, HIGH: money and PII): on → pay profiles, pay runs and their exports
   * are served by services/workforce/payroll (each academy's rows copied there once, on its first
   * authorised call) and finance's public `/finance/pay-profiles`, `/finance/payroll/preview` and
   * `/finance/pay-runs*` paths forward there, each use logged as deprecated; off → finance
   * serves them from its own tables, as before. Global only (where an academy's payroll lives is
   * not the academy's switch); read by finance and payroll through `config.platformCapabilityFlag`
   * (`PAYROLL_CARVE_FLAG`, platform/service-kit/carve-flags.ts). Off in every environment,
   * production included, until the copy is checked on staging. FAILS CLOSED (ACA-3161,
   * `CARVE_FLAGS_FAIL_CLOSED` in ./flags.carves.ts): no copy-back yet, so config refuses to turn it
   * on and reads it off whatever a default or override says; once on, an OFF write is refused.
   */
  "carve.payroll.enabled": offEverywhere("Carve: payroll served by the payroll service", false),
  /**
   * The Video Analytics usage ledger's carve (ACA-2797): on → reserve / settle / release, the
   * hourly expiry and the operator's footage view run in services/vision/video-allowance (each
   * academy's `ai_video_usage` rows copied there once, on its first call), ai's old internal names
   * forward there and `GET /ai/allowances` reads its video meter there; off → ai serves them from
   * its own table, as before. Global only; read by ai and video-allowance through
   * `config.platformCapabilityFlag` (`VIDEO_USAGE_CARVE_FLAG`, platform/service-kit/carve-flags.ts).
   * Off everywhere until the copy is checked on staging; best switched after
   * `carve.video_allowance.enabled`, so a pack spend stays in one service. FAILS CLOSED (ACA-3161,
   * `CARVE_FLAGS_FAIL_CLOSED` in ./flags.carves.ts): no copy-back yet, so config refuses to turn it
   * on and reads it off whatever a default or override says; once on, an OFF write is refused.
   */
  "carve.ai_video_usage.enabled": offEverywhere(
    "Carve: Video Analytics usage ledger served by video-allowance",
    false,
  ),
  /**
   * An operator's contracted Sidekick credits a month for one academy (Enterprise and custom
   * deals). 0 = the plan's; a figure only ever raises the plan's allowance. Set per academy.
   */
  "ai.credits.contractAllowance": {
    label: "Sidekick: contracted credits a month (0 = the plan's)",
    kind: "capability",
    type: "number",
    default: { development: 0, staging: 0, production: 0 },
    tenantOverridable: true,
    userOverridable: false,
  },
  /** An operator's contracted Video Analytics videos a month for one academy. 0 = the plan's. */
  "ai.video.contractAllowance": {
    label: "Video Analytics: contracted videos a month (0 = the plan's)",
    kind: "capability",
    type: "number",
    default: { development: 0, staging: 0, production: 0 },
    tenantOverridable: true,
    userOverridable: false,
  },
  /*
   * --- AI scope wave 2, video core (slice w2-detector-stats). Both off everywhere.
   */
  /**
   * A coach marks four or more pitch landmarks on the match video once per venue; the worker turns
   * positions into metres with that calibration. Off: the calibration endpoints answer not_found
   * and no calibration is sent to the worker (its numbers stay below the family threshold).
   */
  "video.analysis.calibration": onInStagingOnly("Video: venue pitch calibration", true),
  /**
   * Player stats from video: minutes on the pitch, involvements and a heat map per player, on the
   * coach's results screen and (after approval) as development readings. Off: they are dropped at
   * ingest, never stored, shown or sent anywhere.
   */
  "video.analysis.playerStats": onInStagingOnly(
    "Video: player stats (minutes, involvements, heat map)",
    true,
  ),
  /**
   * Match data from video for the Vision analytics (ACA-2829): a pass's receiver and end point, every
   * event's side (ours / theirs) and half, pressing, set pieces, the numbers per half and the pass
   * network, plus a coach's tags and clip playlists. Off: the worker is not asked for any of it, a
   * result's match data is dropped at ingest, and the match-data, periods, tags and playlists
   * endpoints answer not_found. Off in production until the Vision pilot's real runner.
   */
  "video.analysis.matchData": onInStagingOnly(
    "Video: match data (pass receivers, sides, halves, press, set pieces, tags)",
    true,
  ),
  /**
   * The Vision data platform (ACA-2834, ADR 0080): the tracking file per match (Parquet, kept with
   * the raw video, minimised to consented players at approval), recompute from it on the Doha CPU
   * job, the aggregate and edges tables, and text-only search. Off: no tracking file is kept, no
   * tracking job starts, nothing is aggregated or indexed, and the analytics, recompute and search
   * endpoints answer not_found. Off in production until the Vision pilot's real runner.
   */
  "video.analysis.dataPlatform": onInStagingOnly(
    "Video: data platform (tracking store, recompute, aggregates, search)",
    true,
  ),
  /*
   * --- AI scope wave 2, video core (slice w2-studio-moment-ask). Both off everywhere.
   */
  /**
   * "Open this moment in Coach Studio": from a paused moment of an analysed match, the team's
   * coach gets a new Studio board with every tracked player and the ball at their positions. No
   * model. Off: the worker is not asked for sampled positions, any it sends are dropped at
   * ingest, and the moment endpoints answer not_found.
   */
  "video.studioMoment": onInStagingOnly("Video: open a match moment in Coach Studio", true),
  /**
   * "Ask about this match": a Sidekick read tool over a match's event list and stats (never
   * frames) that answers with the matching clips' time ranges. A US academy by this flag alone; an
   * academy in any other data region only while its own setting `ai.video.ask.outsideUs` is on
   * (ACA-1422); an unknown region never. Always through the platform/ai gate, per-child AI consent
   * and the minors rule. Off: the tool is not offered and its read endpoint answers not_found.
   */
  "ai.video.ask": onInStagingOnly("Academorix AI: ask about a match video", true),
  /**
   * Player highlight reels (AI scope wave 2): after a coach approves a match analysis, clips of
   * each confirmed, video-consented player (everyone else blurred), joined into a reel a coach
   * approves before that player's family sees it. Off: every highlight endpoint is not_found and
   * nothing is cut.
   */
  "video.highlights": onInStagingOnly("Video: player highlight reels", true),
  /**
   * L-C1 (ACA-1452): the season in review reel for a family. Made from the child's records
   * (sessions attended, awards, best moments) and only approved highlight reels, after a
   * guardian agrees for that child; video only while everyone in it keeps their video consents
   * (re-checked on every read); no model is used. Off everywhere until an operator turns it on
   * for one academy: every season reel endpoint answers `not_found` and nothing is made.
   */
  "video.seasonReel": offEverywhere("Video: season in review reel for families", true),
  /**
   * F2 (ACA-1507): the shift handover note a staff member leaves at clock-out for the next person
   * (four checks and a short note, no child's health), read in the staff app and on the console's
   * Handover notes widget, kept 90 days. Needs the `workforce` module. On in every environment
   * (CTO ruling 2 Dec 2026, FIG-88, the owner's all features ON for 14 Dec; off everywhere before).
   * An operator can still turn it off for one academy: every handover endpoint then answers
   * `workforce_handover_off` and nothing is stored.
   */
  "workforce.handover": {
    label: "Workforce: shift handover note at clock-out",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * F2 (ACA-1507): training hours logged against a staff credential (counting toward the hours its
   * renewal needs), by the staff member for their own credential or by `safety.manage`. Off
   * everywhere until an operator turns it on for one academy: every training hours endpoint answers
   * `safety_training_hours_off` and nothing is stored. Screens wait for their board.
   */
  "safety.trainingHours": offEverywhere("Safety: training hours against staff credentials", true),
  /**
   * ACA-1372 (CTO ruling 27 Nov, final 2 Dec): recording a staff member as under 18 or a volunteer
   * (`PUT /safety/staff/:staffId/standing`, `safety.manage`). Safeguarding, so off in production
   * until the staging run. It gates the WRITE only: a standing already recorded keeps limiting
   * after the flag is turned off (fails closed): the same credential gate as staff, never the only
   * adult in charge of a session, never medical, safeguarding or payroll data. While it is off the
   * endpoint answers `safety_staff_standing_off` and nothing is stored.
   */
  "safety.staffStanding": onInStagingOnly("Safety: staff under 18 and volunteers", true),
  /**
   * ACA-3482 (owner decision 2026-11-14: a suspended academy keeps its children safe): the
   * register's reads outside the safety services (the session `GET /events/:id`, the session list
   * `GET /events` kept to the register window, the team, its roster and the coach's teams) answer a
   * SUSPENDED academy. Off, unreadable or a catalogue default: refused with `academy_suspended`, as
   * before (fails closed; services/platform/service-kit/suspended-register-reads-rule.ts). Child
   * safety, so off in production until the staging run. Global only.
   */
  "safety.suspendedRegisterReads": {
    label: "Safety: a suspended academy's register still opens",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * F2 (ACA-1507): mileage claims from the staff app: venue to venue (or a named place) and back,
   * at the academy's rate a km, worked out by the server in integer minor units; a claim is an
   * ordinary reimbursement after that (approval, payment, ledger). Needs the `expenses` module
   * (money gate) and a rate set in Finance. Off everywhere, in no all-on list: every mileage
   * endpoint answers `finance_mileage_off` and nothing is stored. Screens wait for their board.
   */
  "finance.mileageClaims": offEverywhere("Finance: mileage claims from the staff app", true),
  /**
   * UAE e-invoicing (ACA-28): an academy's invoices and credit notes written as PINT AE (UBL 2.1,
   * Peppol) and handed to its Accredited Service Provider, in integer minor units
   * (services/pay/commerce/src/modules/uae-einvoice). Money and a tax filing, so it is off
   * everywhere, production included, in no all-on list: the only ASP adapter is the offline fake
   * (production gets none), and the owner still has to register the UAE TRN and open the ASP
   * account. Off: nothing is written or sent. A Platform Operator turns it on for one academy.
   */
  "commerce.einvoicing.uae": offEverywhere(
    "Commerce: UAE e-invoicing (PINT AE through an accredited service provider)",
    true,
  ),
  /**
   * Trial-day assessment from video (AI scope wave 2): an academy films a trial session; trialists
   * whose guardian (or who, as adults) recorded a video consent on the trial get clips and stats
   * next to the coach's outcome, for registrations.review staff only; everyone else is blurred.
   * Needs video.analysis. Off: every trial video endpoint is not_found and nothing is stored.
   */
  "video.trialDay": onInStagingOnly("Video: trial-day assessment", true),
  /**
   * Skills challenges counted from a phone video (AI scope wave 2): a coach sets a challenge, a
   * guardian or adult athlete records a clip of up to 60 s, the video worker counts or times it
   * (the local fake runner until the video DPIA is signed), and the result goes on progress and
   * the team leaderboard. Off: every skills endpoint answers not_found and nothing is scored.
   */
  "video.skillsChallenges": onInStagingOnly("Video: skills challenges from a phone clip", true),
  /**
   * Brand import from the academy's public website (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md
   * Pass map, pass patterns and quadrant chart of an analysed match (ACA-1430): made from the
   * match's pass events for the team's coach, who sees a number or a name only for a track they
   * confirmed and whose athlete still has a video consent. Needs `video.analysis`. Off everywhere
   * until its screens exist (they wait for a board): the endpoint answers `not_found`.
   */
  "video.passMap": offEverywhere("Video: pass map, patterns and quadrant chart", true),
  /**
   * The coach's spoken note on a match (ACA-1430): a short voice recording kept with the match,
   * for the team's coaches and the staff who may open the match, never for families. It is never
   * transcribed or analysed. Needs `video.analysis`. Off everywhere until its screens exist (they
   * wait for a board): every note endpoint answers `not_found`, and nothing is stored.
   */
  "video.matchNote": offEverywhere("Video: the coach's spoken note on a match", true),
  /**
   * item 12): `POST /tenancy/branding/import-preview` asks context.dev (formerly Brand.dev) for the
   * site's public brand and answers a proposal that nothing saves. Off everywhere: the endpoint
   * answers `not_found` and nothing is sent to the provider. Not live until the owner signs the
   * DPIA in `apps/academorix/docs/src/internal/policies/dpia-brand-import-context-dev.md` (the ACA-1419 pack) and sets
   * `ContextDevApiKey`. Global only. Off stays the decision (ACA-1439, CTO decision 26 Nov).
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
   * Amazon Bedrock (eu-north-1) as an AI provider, the platform default where it is on (ACA-2892).
   * Owner ruling, 30 Nov 2026 (via the CTO): ALWAYS ON in staging and production; off in
   * development (no key in CI). No academy or user can turn it off (not overridable: a tenant or
   * user write is refused, and a stored tenant or user value is ignored when read). The only off
   * switch is a Platform Operator's GLOBAL override, kept as the incident kill switch (audited);
   * off, it fails closed: a call with athlete data is refused (`ai_athlete_data_needs_bedrock`)
   * unless the academy chose the Claude API itself, Bedrock is hidden and refused, and
   * `ai.provider.default` / `ai.provider.byCapability` are ignored. Read from the flag store only:
   * when the store can't be read, Bedrock reads as off (provider-policy.ts `flagOnFromStore`).
   */
  "ai.provider.bedrock": {
    label: "Academorix AI: Amazon Bedrock provider",
    kind: "capability",
    type: "boolean",
    // Production OFF since 9 Dec 2026 (owner, ACA-4070): Academorix AI runs on the Claude API; the
    // Bedrock key is rejected and the AWS account is blocked. An operator's global ON brings it back.
    default: { development: false, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * ADR 0046 (regional cells), Phase 0: sign-up's "Where should your academy's data be stored?"
   * choice. On: the academy step lists the region registry — live regions selectable, coming-soon
   * ones disabled with a "notify me" note — and sends the choice; the API still accepts only this
   * cell's own region. Off (the default everywhere): no choice is shown and the academy is created
   * in the cell's region, exactly as before. Read by `GET /signup/data-regions`. Global only:
   * there is no academy yet to override it for.
   */
  "tenancy.signup.regionPicker": {
    label: "Sign-up: choose where the academy's data is stored",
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
   * site document (`PUT /marketing/site` with a v2 draft) and its preview. On everywhere from
   * day 1 (owner, 15 Nov): development, staging and production. A Platform Operator can turn it
   * off for one academy (tenant override) or for every academy (global override); with it off,
   * Settings → Website and Settings → Branding behave exactly as before.
   */
  "sites.builder": {
    label: "Website editor",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * The redesigned academy website renderer (plan sites-builder-2026-11-12, Stage 1). Read when
   * the academy publishes: the publish records which renderer the live copy uses, because the
   * public site has no signed-in caller to read flags with. On everywhere from day 1 (owner,
   * 15 Nov): development, staging and production. A Platform Operator can turn it off for one
   * academy (tenant override) or globally; either way it takes effect at the academy's next
   * publish. A site saved by the Website editor (v2) always uses the new renderer.
   */
  "sites.renderer": {
    label: "Website: new design",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Website co-editing (plan sites-builder-2026-11-12 §18, Stage 3b): several members edit one
   * shared live draft of the website at once (`/website/sync`, a Yjs document stored by
   * marketing), instead of the Website editor's autosave with its version guard. Needs
   * `sites.builder` too; both are checked on the server. On everywhere from day 1 (owner,
   * 15 Nov): development, staging and production. A Platform Operator can turn it off for one
   * academy (tenant override) or globally; with it off the Website editor behaves exactly as in
   * 3a (autosave with its version guard).
   */
  "sites.coedit": {
    label: "Website: edit together",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Website widgets (study 03-embed-widgets §12, canvas EmbedSetup / EmbedSnippet / EmbedKeys /
   * EmbedUsage): the console's "Add a widget to your site" screens at `/website/widgets`, which
   * build the code an academy pastes on a site it already runs from its published website's own
   * choices. Needs a published website from the Website editor (`sites.builder`); who may set
   * widgets up is `site.content.edit`. The widget frames themselves are switched on the sites
   * Worker (`SITES_WIDGETS=on` in `apps/sites/sites/wrangler.jsonc`). On everywhere from day 1 (owner,
   * 15 Nov): development, staging and production. A Platform Operator can turn it off for one
   * academy (tenant override) or globally; the frames themselves go off only by setting
   * `SITES_WIDGETS` to anything but "on" on the Worker.
   */
  "sites.widgets": {
    label: "Website widgets",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: true,
    userOverridable: false,
  },
  /**
   * Reading a document's details with the AI-assisted OCR provider (AWS Textract, eu-west-1). A
   * passport or Emirates ID would leave the UAE, which the owner's data-residency rule forbids, so
   * the OCR service refuses before any provider call while this is off (the existing "not
   * available" answer), and the apps hide the read-details button when the server says so. Off in
   * every environment; platform only, an academy cannot turn it on. Turn it on only with the
   * owner's written decision on a UAE-resident provider or an exception.
   */
  "documents.ocr.textract": {
    label: "Documents: read details with AWS Textract (eu-west-1)",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * A child's document opens only from its record, reason first (ACA-3225, HIGH: child data;
   * `services/platform/files/src/modules/files/functions/document-open-gate.function.ts`). Staff open a
   * document through documents' `openDocument`, which asks why, writes the reason to the child's access
   * log (which the guardians read) and the audit chain, then signs a five-minute private link; that route
   * is always on. This switch closes the old way round it: with it ON, the generic signed download
   * (`GET /files/:fileId/download`) refuses a `document` file to a reader whose only right is the
   * `documents.manage` permission (`files_document_opens_from_its_record`); the uploader and the readers
   * the documents service granted (the child's guardians) still open it there. Read per request by files.
   * Only a flag store that answers OFF keeps the old route; ON, or a store that cannot be read, refuses
   * (fails closed). On in development and staging; OFF in production (FIG-88 ship-first rule) until its
   * staging run, then a Platform Operator turns it on. Global only.
   */
  "documents.openWithReason": {
    label: "Documents: a child's document opens only from its record, with a reason",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Publishing community posts to the academy's outside social channels through Buffer (decision
   * CD-22): stays off until a lawyer has read the consent wording. With it off the settings write
   * for the Buffer key and `publishPostExternal` are refused and the entry point is hidden. Off in
   * every environment; platform only.
   */
  "community.externalPublishing.available": {
    label: "Community: publishing to outside social channels is available",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Community video (clips, live, replays on Cloudflare Stream, which stores video outside the
   * UAE). The provider registry also needs this flag, so setting the `CloudflareStream` secret
   * alone can never turn video on for every ready academy. Off in every environment; platform only.
   */
  "community.video.available": {
    label: "Community: video (Cloudflare Stream) is available",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * The console's new shell (console revamp R1-04 to R1-15, cbc6fc6270:docs/plans/console-revamp-2026-11-13.md
   * Venue cameras (ACA-2830 / ACA-2832), the academy's Ops switch: cameras at its venues (a camera that sends its own
   * stream, or a venue recorder's RTSP cameras) may connect and record booked sessions that have recording switched on,
   * behind the automatic consent gate; a recorder may pair. Off in every environment; an operator turns it on for one
   * academy (owner, 28 Nov: live venue at 100% behind Ops switches). Never per member. Needs
   * `venue.cameras.available` too.
   */
  "venue.cameras": offEverywhere(
    "Venue: cameras, streams and recorders (academy Ops switch)",
    true,
  ),
  /**
   * The coach live view (ACA-2833, ADR 0081), the academy's switch: coaches of a session's team may watch a venue
   * camera live (about a second behind: from the venue recorder over the venue network, or WebRTC playback from the
   * streaming provider) while the session is armed by the consent gate. Never families, never public. Off in every
   * environment and in no all-on list; an operator turns it on per academy. Never per member. Needs
   * `venue.cameras.available` and `venue.cameras` too.
   */
  "venue.cameras.liveView": offEverywhere(
    "Venue: coach live view of the cameras (academy switch)",
    true,
  ),
  /**
   * Venue cameras, the platform kill switch: off stops every camera and recorder of every academy at once (no arm
   * lease is given, nothing new records, uploads wait) whatever the academy switches say. Off in every environment;
   * platform only.
   */
  "venue.cameras.available": {
    label: "Venue: cameras are available on the platform (kill switch)",
    kind: "capability",
    type: "boolean",
    default: { development: false, staging: false, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Staff status (ACA-1837, services/workforce/workforce): a coach or staff member shows a status word
   * (on the pitch, in a session, off today, at a tournament) that clears itself, optionally worked out
   * from the schedule and the clock-in; families and the front desk read the WORD only, never a place.
   * Server only so far (the screens wait for their board). OFF in every environment until a Platform
   * Operator turns it on for one academy (the tenant override in the operator console's flag list);
   * it is not in the owner's all-on list. The endpoints also need the `workforce` module and refuse
   * with `workforce_status_off` while this flag is off, whatever a client shows.
   */
  "workforce.staffStatus": offEverywhere("Workforce: staff status word", true),
  /**
   * Staff photo notice, the two remaining leaks (ACA-683 promotion #8c, ACA-2964 / ACA-2965): while
   * a staff member has not acknowledged the photo notice line (`staff.photo.requireAcknowledgement`,
   * on by default), (a) a published Showcase output carrying their photo is hidden from families
   * (its community copy is signed for nobody; never deleted) and comes back by itself once they
   * acknowledge, and (b) the media library refuses to copy their photo into a slot families see
   * (a community post), while posts already copied are hidden the same way. Hide and restore are
   * audited with ids only. Promotion #8d (d1) adds (c): an upload into any slot families or the
   * public see whose DECODED pixels exactly match a staff photo that is not shown and acknowledged
   * (pending, waiting for the notice, withdrawn, replaced) is refused
   * (`files_upload_matches_staff_photo`, services/platform/files/src/modules/files/actions/staff-photo-hashes.ts); off,
   * nothing is decoded or compared, and (#8d d4, CTO ruling 0) nothing about a staff photo's bytes
   * is processed or stored either: no hash is recorded (upload, copy, widths, the backfill cron
   * returns before any read) and no copy's source photo id is written; turned on, the backfill
   * hashes the staff photos that exist then. PER ACADEMY, default OFF everywhere (#8d d4b, CTO
   * 1 Dec): an operator turns it on for a pilot academy first (the academy layer); every gated path
   * reads it for THAT academy (`config.academyCapabilityFlag`, crons included), and OFF at either
   * level is OFF: a stored global OFF is a kill switch no academy ON overrides, and an academy's
   * stored OFF beats a global ON. Never per member. HIGH risk, it stays off until the adversarial
   * verify passes. Off releases every hold within one sweep (5 minutes).
   */
  "staffPhoto.hideUnacknowledgedPublished": offEverywhere(
    "Staff photos: hide published family-visible copies until the notice is acknowledged",
    true,
  ),
  /**
   * Staff photo notice, who counts as staff for the viewer (ACA-2956): the gate that decides whether
   * a viewer sees a staff member's approved photo before the notice line is acknowledged trusted the
   * session's built-in staff role first, which ignores a grant's start and end dates. On, the gate
   * asks only iam's `activeStaff` (built-in and custom roles, dates applied), so a just-expired or
   * future-dated staff grant no longer sees unacknowledged photos. Off (the default, in every
   * environment, production included), the earlier rule stands. An unreadable flag counts as off.
   * Safeguarding-adjacent, so platform-wide (one switch, no academy or member override); an
   * operator turns it on in staging first.
   */
  "staffPhoto.viewerStaffByGrantDates": offEverywhere(
    "Staff photos: the viewer counts as staff only through iam (grant dates applied)",
    false,
  ),
  /**
   * section 4): the new frame, rail, top bar, panel slot, account menu, Settings window and Activity.
   * On everywhere from day 1 (owner rule, 20 Nov: every feature ships enabled); an academy or a
   * person can still turn it off while the old shell exists. The Ops console uses no flag.
   */
  "console.shell.v2": {
    label: "Console: the new shell",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: true,
    userOverridable: true,
  },
  /**
   * The layout overview (G5, ACA-1249): Academy settings › General › Layout, counting what the
   * academy changed from the standard console (shared views, dashboards, rail items, widgets, per
   * role) with a link to customise each. Off in every environment until a Platform Operator turns
   * it on for one academy or for all (ideas workflow, owner 28 Nov: built behind its own flag,
   * off). The server enforces it too: `settings.layoutOverview` and `reports.savedReportSummary`
   * refuse while it is off, and the console hides the page. Never in an all-on list.
   */
  "console.layoutOverview": offEverywhere("Console: layout overview settings page", true),
  /**
   * The console's Studio-backed content (ACA-757, row C10): the sign-in panel's slides
   * (`GET /public/console-content`, a public read before sign-in) and the "What's new" notes
   * (`GET /support/whats-new`) come from the Studio's `signInSlide` / `whatsNewNote` documents,
   * read by support over Sanity's public CDN (no token in any client). Off, both answer empty and
   * the console shows its built-in slides and release notes, which also stay the fallback on an
   * error or an empty answer. Platform-wide (no academy or member override): the sign-in page has
   * no academy. HIGH (a public read): on in development and staging, OFF in production until an
   * operator turns it on after the read is seen working in staging.
   */
  "console.content.sanity": {
    label: "Console: sign-in slides and What's new from the Studio",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
  },
  /**
   * Assistant quality as named modes (AI-L7, ACA-1515): Fast, Balanced and Smart instead of model
   * names, the academy's default mode and its lock (Settings › AI), and the mode picker in the
   * console and mobile composers. Off in every environment until a Platform Operator turns it on
   * for one academy or for all (ideas workflow, owner 28 Nov: built behind its own flag, off).
   * In effect only while `ai.routing.smallModel` is on too. The server enforces it:
   * `ai.aiQualityModes` / `ai.updateAiQualityModes` refuse while it is off and the engine ignores
   * any mode sent. Never in an all-on list.
   */
  "ai.assistant.qualityModes": offEverywhere("Academorix AI: Assistant quality modes", true),
  /**
   * Academy quick reactions (L3, ACA-1839): the academy picks the three reactions its members tap
   * first in the Community and under messages (Settings keys `community.quickReactions` and
   * `messaging.quickReactions`). Off in every environment until a Platform Operator turns it on for
   * one academy or for all (ideas workflow, owner 28 Nov: built behind its own flag, off). The server
   * enforces it: `community.communityQuickReactions` / `updateCommunityQuickReactions` and
   * `messaging.messagingQuickReactions` / `updateMessagingQuickReactions` refuse while it is off, and
   * `communityHome.quickReactions` keeps the standard six. Never in an all-on list.
   */
  "comms.quickReactions": offEverywhere("Comms: academy quick reactions", true),
  /**
   * The academy's crest as a reaction (L4, ACA-1840): next to the emoji, members react with their
   * academy's crest (the logo in its brand settings) in the Community and under messages. Off in
   * every environment until a Platform Operator turns it on for one academy or for all (ideas
   * workflow, owner 28 Nov: built behind its own flag, off). The server enforces it:
   * `community.communityCrestReaction` / `messaging.messagingCrestReaction` refuse while it is off,
   * and `setReaction` / `reactToMessage` refuse adding `:crest:`. Turn it on only once the reaction
   * bars that draw the crest have shipped (design first, with ACA-1839). Never in an all-on list.
   */
  "comms.crestReaction": offEverywhere("Comms: academy crest as a reaction", true),
  /**
   * Naming rules for teams, chat groups and channels (L5, ACA-1841): the academy keeps prefixes per
   * kind ("U12-", "GK-", "Parents-"; Settings keys `tenancy.naming.*`), offered as a hint when a
   * team, a chat group or a channel is created and kept only when staff send one. Off in every
   * environment until a Platform Operator turns it on for one academy or for all (ideas workflow,
   * owner 28 Nov: built behind its own flag, off). The server enforces it:
   * `tenancy.namingRules` / `tenancy.updateNamingRules` refuse while it is off, and
   * `tenancy.upsertTeam`, `messaging.startGroup` and `messaging.sendBroadcast` refuse a
   * `namePrefix`. A name sent without one is kept as typed either way. Never in an all-on list.
   */
  "tenancy.namingRules": offEverywhere(
    "Academy: naming rules for teams, groups and channels",
    true,
  ),
  /**
   * K1 (ACA-703): ⌘K starts a form with what was typed filled in ("New athlete: Sara Ali", "New
   * team", "Send an announcement"). The form opens empty of everything else and nothing is saved
   * until the person finishes it; each row is offered only where the person may open that form.
   * On in staging, off in development and production until a Platform Operator turns it on for an
   * academy (unheld ideas, owner 28 Nov late: every new feature off by default per academy).
   */
  "palette.actions": onInStagingOnly("Command center: start a form from what was typed", true),
  /**
   * K2 (ACA-1201): the desktop app's launcher. A global shortcut (⌥ Space, Ctrl+Alt+Space) brings
   * the Electron app forward on the K1 palette and the menu bar lists today's sessions (time and
   * team, never a child's name) and what waits for the person. Desktop only; the web console reads
   * nothing of it. On in staging, off in development and production until a Platform Operator
   * turns it on for an academy.
   */
  "desktop.launcher": onInStagingOnly("Desktop app: launcher shortcut and menu bar", true),
  /*
   * The Apps store's pilot switches (ACA-2603, CTO ruling 3, 29 Nov 2026): the one status source of
   * the store (apps/academorix/landing `lib/apps-store/store-status.ts`) shows an app Coming wherever its switch is
   * off and Live once it is on, with no list of Coming apps in code. A Coming app never carries a
   * price or an install card. On in development and staging so testers see the app; OFF in
   * production and in no all-on list until the owner turns each one on. Platform only (one answer
   * for the public store, never per academy).
   */
  "apps.payments.live": {
    label: "Apps store: Payments is live",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
    note: "Payments (card payments through Stripe Connect) shows Coming in the Apps store while this is off.",
  },
  "apps.adsConnector.live": {
    label: "Apps store: The Ads connector is live",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
    note: "The Ads connector (trial bookings reported to the ad platforms) shows Coming in the Apps store while this is off.",
  },
  "apps.liveStreaming.live": {
    label: "Apps store: Live streaming is live",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
    note: "Live streaming (sessions and matches streamed to the academy community) shows Coming in the Apps store while this is off.",
  },
  "apps.payrollWps.live": {
    label: "Apps store: Payroll and WPS is live",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: true },
    tenantOverridable: false,
    userOverridable: false,
    note: "Payroll and WPS (pay runs and WPS salary files) is live in the Apps store in production (CTO ruling 2 Dec 2026, FIG-88, the owner's all features ON for 14 Dec); it shows Coming while this is off.",
  },
  "apps.brandedStoreApp.live": {
    label: "Apps store: The Branded store app is live",
    kind: "capability",
    type: "boolean",
    default: { development: true, staging: true, production: false },
    tenantOverridable: false,
    userOverridable: false,
    note: "The Branded store app (the academy's own app in the Apple and Google stores) shows Coming in the Apps store while this is off.",
  },
  /**
   * ADR 0084 section 5 (ACA-2961, wave 0): the visible contribution ids in `GET /me/config`. Off =
   * the Member Config carries no visible ids and every shell renders none of a moved kind's
   * contributed items (it fails closed; its chrome still renders). On in staging so wave 0 can be
   * verified there; off in production until the owner's yes after that verify. No non-HIGH wave
   * (5, 9, 10, 12) lands in production before this is on there. Global: one answer for every
   * academy (the per-academy switch is each wave's `contributions.<product>`).
   */
  "config.visibleContributions": onInStagingOnly(
    "Module contributions: visible ids in the member config",
    false,
  ),
  /**
   * ADR 0084 section 11 (ACA-2961): the HIGH wave of the `platform` product. Off (the default
   * everywhere until the wave is verified) serves each moved item from its hand list; on serves the
   * module's declaration. A switch, never a second registration (the flag manifest lists the ids).
   */
  "contributions.platform": offEverywhere("Module contributions: the platform wave", true),
  /**
   * ADR 0084 section 11 (ACA-2961): the HIGH wave of the `id` product. Off (the default
   * everywhere until the wave is verified) serves each moved item from its hand list; on serves the
   * module's declaration. A switch, never a second registration (the flag manifest lists the ids).
   */
  "contributions.id": offEverywhere("Module contributions: the id wave", true),
  /**
   * ADR 0084 section 11 (ACA-2961): the HIGH wave of the `academorix` product. Off (the default
   * everywhere until the wave is verified) serves each moved item from its hand list; on serves the
   * module's declaration. A switch, never a second registration (the flag manifest lists the ids).
   */
  "contributions.academorix": offEverywhere("Module contributions: the academorix wave", true),
  /**
   * ADR 0084 section 11 (ACA-2961): the HIGH wave of the `pay` product. Off (the default
   * everywhere until the wave is verified) serves each moved item from its hand list; on serves the
   * module's declaration. A switch, never a second registration (the flag manifest lists the ids).
   */
  "contributions.pay": offEverywhere("Module contributions: the pay wave", true),
  /**
   * ADR 0084 section 11 (ACA-2961): the HIGH wave of the `care` product. Off (the default
   * everywhere until the wave is verified) serves each moved item from its hand list; on serves the
   * module's declaration. A switch, never a second registration (the flag manifest lists the ids).
   */
  "contributions.care": offEverywhere("Module contributions: the care wave", true),
  /**
   * ADR 0084 section 11 (ACA-2961): the HIGH wave of the `vision` product. Off (the default
   * everywhere until the wave is verified) serves each moved item from its hand list; on serves the
   * module's declaration. A switch, never a second registration (the flag manifest lists the ids).
   */
  "contributions.vision": offEverywhere("Module contributions: the vision wave", true),
  /**
   * ADR 0084 section 11 (ACA-2961): the HIGH wave of the `studio` product. Off (the default
   * everywhere until the wave is verified) serves each moved item from its hand list; on serves the
   * module's declaration. A switch, never a second registration (the flag manifest lists the ids).
   */
  "contributions.studio": offEverywhere("Module contributions: the studio wave", true),
  /**
   * ADR 0084 section 11 (ACA-2961): the HIGH wave of the `competitions` product. Off (the default
   * everywhere until the wave is verified) serves each moved item from its hand list; on serves the
   * module's declaration. A switch, never a second registration (the flag manifest lists the ids).
   */
  "contributions.competitions": offEverywhere("Module contributions: the competitions wave", true),
  /**
   * ADR 0084 section 11 (ACA-2961): the HIGH wave of the `desk` product. Off (the default
   * everywhere until the wave is verified) serves each moved item from its hand list; on serves the
   * module's declaration. A switch, never a second registration (the flag manifest lists the ids).
   */
  "contributions.desk": offEverywhere("Module contributions: the desk wave", true),
  /**
   * ADR 0084 section 11 (ACA-2961): the HIGH wave of the `showcase` product. Off (the default
   * everywhere until the wave is verified) serves each moved item from its hand list; on serves the
   * module's declaration. A switch, never a second registration (the flag manifest lists the ids).
   */
  "contributions.showcase": offEverywhere("Module contributions: the showcase wave", true),
  /**
   * ADR 0084 section 11 (ACA-2961): the HIGH wave of the `community` product. Off (the default
   * everywhere until the wave is verified) serves each moved item from its hand list; on serves the
   * module's declaration. A switch, never a second registration (the flag manifest lists the ids).
   */
  "contributions.community": offEverywhere("Module contributions: the community wave", true),
  /**
   * ADR 0084 section 11 (ACA-2961): the HIGH wave of the `workforce` product. Off (the default
   * everywhere until the wave is verified) serves each moved item from its hand list; on serves the
   * module's declaration. A switch, never a second registration (the flag manifest lists the ids).
   */
  "contributions.workforce": offEverywhere("Module contributions: the workforce wave", true),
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

/**
 * Flags renamed after values may have been stored under their old key (ACA-2616): the store reads
 * an old key's global override as the new key's (`moveLegacyOverrides`) until the new key is
 * written, and a write of the new key removes the old row (services/platform/config/src/modules/flags/services/store.service.ts).
 * Nothing is copied by a migration, so the old row and its history stay as they were.
 */
export const LEGACY_FLAG_MOVES = [
  { from: "ai.bedrock.model", to: MODEL_TIER_FLAG.main },
  { from: "ai.bedrock.smallModel", to: MODEL_TIER_FLAG.fast },
] as const satisfies readonly { from: string; to: FlagKey }[];

/** The old key a renamed flag was stored under, or null. */
export const legacyKeyOf = (key: string): string | null =>
  LEGACY_FLAG_MOVES.find((m) => m.to === key)?.from ?? null;

/** One old key's stored value that was NOT carried over, and why. */
export interface LegacyOverrideDrop {
  from: string;
  to: string;
  value: unknown;
  /** "not_allowed": the new flag's format refuses it (the new key keeps its default). */
  reason: "not_allowed";
}

/**
 * One layer's overrides with the renamed keys moved (pure): an old key's value becomes the new
 * key's when the new key has no override of its own and the value fits the new flag (an empty
 * text is "the default", so it is dropped without a record); the old key is always removed.
 * `dropped` lists the values that did not fit (the new key keeps its default) for the log.
 */
export function moveLegacyOverrides(overrides: OverrideMap): {
  overrides: Record<string, unknown>;
  dropped: LegacyOverrideDrop[];
} {
  const out: Record<string, unknown> = { ...overrides };
  const dropped: LegacyOverrideDrop[] = [];
  for (const m of LEGACY_FLAG_MOVES) {
    if (!Object.hasOwn(out, m.from)) continue;
    const value = out[m.from];
    delete out[m.from];
    if (Object.hasOwn(out, m.to)) continue;
    const def: FlagDefinition = FLAG_CATALOGUE[m.to];
    if (typeof value === "string" && value.trim() === "") continue;
    if (fits(def, value) && flagValueProblem(def, value) === null) out[m.to] = value;
    else dropped.push({ from: m.from, to: m.to, value, reason: "not_allowed" });
  }
  return { overrides: out, dropped };
}

/** The tier flag keys, in tier order (deep, main, fast, vision). */
export const MODEL_TIER_FLAG_KEYS: readonly TierFlagKey[] = MODEL_TIERS.map(
  (t) => MODEL_TIER_FLAG[t],
);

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
 * and AI are opt-in flags for every type, so they are not type-gated here. Safeguarding and
 * raising a concern are never hidden by a type (CTO ruling 2, ACA-2583, 28 Nov 2026): a concern
 * must always land in a queue, whatever the academy is, so no feature lists them
 * (`NEVER_TYPE_HIDDEN`, checked by `typeHidesNeverHidden`).
 */
export const FEATURE_MODULES: Readonly<Partial<Record<FeatureKey, readonly ModuleKey[]>>> = {
  matches: ["competition"],
  competitions: ["competition"],
  progress: ["goals", "performance", "pathways", "awards"],
  medical: ["medical", "medicalRecords"],
  reception: ["frontDesk"],
};

/** Modules no business type may hide: every academy can raise a concern and run its case queue. */
export const NEVER_TYPE_HIDDEN = [
  "safeguarding",
  "raiseConcern",
] as const satisfies readonly ModuleKey[];

/** Every module a business type can leave out (each listed by a feature of FEATURE_MODULES). */
export const TYPE_MODULES: readonly ModuleKey[] = MODULE_KEYS.filter((k) =>
  Object.values(FEATURE_MODULES).some((mods) => mods?.includes(k)),
);

/**
 * The type-governed modules whose flag no operator sets per academy (`tenantOverridable: false`):
 * the server refuses them by the business type itself, read from tenancy and never from config
 * (`makeTypeGate` in services/platform/service-kit/module-gate.ts), so a config outage never changes a medical read
 * (CTO ruling 2, ACA-2583). The other type-governed modules are refused through their own module
 * gate, whose `moduleFlag` answer applies the same type rule.
 */
export const TYPE_GATED_MODULES = [
  "medical",
  "medicalRecords",
  "frontDesk",
] as const satisfies readonly ModuleKey[];

export type TypeGatedModule = (typeof TYPE_GATED_MODULES)[number];

export const isTypeModule = (k: string): boolean => TYPE_MODULES.some((m) => m === k);

/**
 * The modules the business type leaves out (what an operator may add to it for one academy,
 * "modules added to this type"), in catalogue order.
 */
export function typeModulesAddable(businessType: string): ModuleKey[] {
  const on = new Set<string>(
    businessTypeOf(businessType).features.flatMap((f) => FEATURE_MODULES[f] ?? []),
  );
  return TYPE_MODULES.filter((k) => !on.has(k));
}

/**
 * Whether the business type, plus the modules an operator added to it for this academy
 * (`added`, stored with the academy's structure in tenancy), lets the academy have `key`. A module
 * no feature governs is always allowed. One rule for the server (config's `moduleFlag`, the type
 * gate) and the clients (the Member Config, through `businessTypeModules`).
 */
export function typeAllows(businessType: string, key: string, added: readonly string[]): boolean {
  if (!isTypeModule(key)) return true;
  return !typeModulesAddable(businessType).some((k) => k === key) || added.includes(key);
}

/**
 * `allowed` minus the modules the academy's business type leaves out (a gym has no
 * competition), unless an operator added the module to the type for this academy (`added`, the
 * tenancy opt-in list; owner decisions 2026-10-18 made the type a default, CTO ruling 2 of
 * ACA-2583 moved the exception from a raw stored flag override to that list). Order follows
 * `allowed`.
 */
export function businessTypeModules(
  businessType: string,
  allowed: readonly string[],
  added: readonly string[] = [],
): string[] {
  return allowed.filter((k) => typeAllows(businessType, k, added));
}

/**
 * The (business type, module) pairs where a type would hide a module of `neverHidden`: empty for
 * the real catalogue. Pure, so a test can hand it a FEATURE_MODULES that lists safeguarding and
 * watch it fail.
 */
export function typeHidesNeverHidden(
  featureModules: Readonly<Partial<Record<FeatureKey, readonly string[]>>>,
  types: readonly { key: string; features: readonly FeatureKey[] }[],
  neverHidden: readonly string[] = NEVER_TYPE_HIDDEN,
): { type: string; module: string }[] {
  const governed = new Set(Object.values(featureModules).flatMap((m) => m ?? []));
  const out: { type: string; module: string }[] = [];
  for (const t of types) {
    const on = new Set(t.features.flatMap((f) => featureModules[f] ?? []));
    for (const m of neverHidden)
      if (governed.has(m) && !on.has(m)) out.push({ type: t.key, module: m });
  }
  return out;
}
