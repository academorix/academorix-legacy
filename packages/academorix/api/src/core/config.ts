import {
  type CAPABILITY_FLAGS,
  FLAG_CATALOGUE,
  defaultFlags,
  isFlagKey,
  type AppEnv,
  type FlagScalar,
  type FlagValues,
  type ModuleKey,
} from "./flags";
import type { MemberContributions } from "./contributions";
import type { TenantThemeInputWire, UserAppearanceWire } from "./platform/theming";

/*
 * Remote configuration (spec 042) — the two payloads every client reads before it renders.
 *
 *   bootstrap   GET /config/bootstrap   public, cacheable 60 s. Release policy per platform, the
 *                                       update decision for this build, platform status, locales,
 *                                       global flags and — when a hint resolves — the academy's
 *                                       public branding (name, slug, logos, theme input).
 *   myConfig    GET /me/config          signed in, private. The active academy (from the session,
 *                                       never an input): branding, enabled modules, plan
 *                                       entitlements, payment config, locale defaults, effective
 *                                       flags, onboarding summary. A section whose owner did not
 *                                       answer in 2 s is `unavailable`; the rest is still served.
 *
 * Both carry a strong ETag; the http adapter re-validates with `If-None-Match` and a 304 answers
 * with the payload it already holds. Everything here is RENDERING GUIDANCE: every action is still
 * authorised by the API (Requirement 7.4).
 *
 * The wire types are declared once, here, and the Encore service compiles against them
 * (`services/platform/config` imports this module), so the server and every client share one shape.
 */

export type ConfigPlatform = "ios" | "android" | "web";
export const CONFIG_PLATFORMS: readonly ConfigPlatform[] = ["ios", "android", "web"];

export interface ReleasePolicy {
  platform: ConfigPlatform;
  /** A build below this sees a dismissible "update available" notice (once a day). */
  minimumVersion: string;
  /** A build below this must update before use. */
  forceUpdateBelow: string;
  /** Store / download page; null = the platform's default store. */
  updateUrl: string | null;
}

export interface PlatformStatus {
  state: "operational" | "maintenance";
  message: string | null;
  /** Expected end (ISO), when known. */
  until: string | null;
}

export type UpdateDecision = "none" | "notice" | "force";

export interface EffectiveFlags {
  /** `defaults` when the override store could not be read (catalogue defaults only). */
  source: "store" | "defaults";
  values: Record<string, FlagScalar>;
}

/** The academy's theme input as stored today; spec 043 grows it into a full theme source. */
export interface AcademyThemeInput {
  brandColor: string | null;
}

/** Public fields only — never member counts, plan or contact details (Requirement 3.6). */
export interface AcademyBranding {
  id: string;
  slug: string;
  name: string;
  logo: { light: string | null; dark: string | null };
  theme: AcademyThemeInput | null;
  poweredBy: true;
}

export const ACADEMY_BRANDING_FIELDS = [
  "id",
  "slug",
  "name",
  "logo",
  "theme",
  "poweredBy",
] as const;

export interface BootstrapConfig {
  generatedAt: string;
  status: PlatformStatus;
  /** The policy for the requesting platform. */
  release: ReleasePolicy;
  /** Every platform's policy. */
  releases: ReleasePolicy[];
  /** The server's decision for the requesting build's version. */
  updateDecision: UpdateDecision;
  locales: { codes: string[]; default: string };
  /** Catalogue defaults + global overrides (no tenant or user layer before sign-in). */
  flags: EffectiveFlags;
  /** null when no hint was given or none resolved (same status code either way). */
  academy: AcademyBranding | null;
}

export interface ConfigSection {
  status: "ok" | "unavailable";
  /** Why a section is unavailable: `timeout`, `error`, `not_provided`. */
  reason?: string;
}

export type OnboardingState = "not_started" | "in_progress" | "complete";

export interface MemberConfig {
  generatedAt: string;
  /** null when the session has not entered an academy (user-level parts only). */
  academy:
    | (ConfigSection & {
        id: string;
        branding: AcademyBranding | null;
        /** The full academy theme input (spec 043); null = the Academorix baseline. */
        theme: TenantThemeInputWire | null;
        /** The academy's IANA zone (its first region's, else its country's); null = unknown. */
        timezone: string | null;
        /** The academy's reporting currency (ISO 4217); null = unknown. */
        currency: string | null;
      })
    | null;
  modules: ConfigSection & {
    /** Module keys allowed by the plan AND switched on by the flags. */
    enabled: string[];
    /** Capability keys (e.g. `academyBranding`) allowed by the plan AND switched on. */
    capabilities: string[];
  };
  plan: ConfigSection & {
    plan: string | null;
    /** The plan's state (the section's own `status` says whether tenancy answered). */
    planStatus: "trialing" | "active" | "read_only" | null;
    trialEndsAt: string | null;
    readOnly: boolean;
    limits: Record<string, number | boolean | null> | null;
    usage: Record<string, number | null>;
    /** Module keys the plan allows. */
    modules: string[];
    /** Capability keys the plan includes. */
    capabilities: string[];
  };
  payments: ConfigSection & {
    /** Stripe publishable key (public configuration, never a secret); null = not configured. */
    publishableKey: string | null;
    connect: "none" | "pending" | "active" | "restricted";
    currencies: string[];
    methods: ("card" | "applePay" | "desk" | "wallet")[];
    /** How catalogue prices are shown (server-decided); null = show them as stored. */
    prices: PriceDisplay | null;
  };
  locale: ConfigSection & { default: string; supported: string[]; digits: "latn" | "arab" };
  flags: ConfigSection & EffectiveFlags;
  onboarding: ConfigSection & {
    personal: { status: OnboardingState; nextStep: string | null } | null;
    academy: { status: OnboardingState; nextStep: string | null } | null;
  };
  /** The member's Appearance Preference (spec 043); null until they first save one. */
  appearance: UserAppearanceWire | null;
  /**
   * The visible contribution ids (ADR 0084 section 5), behind `config.visibleContributions`.
   * Absent from an older server: a shell reads it only through `visibleContributionIds`, which
   * fails closed (no contributed item of a moved kind renders).
   */
  contributions?: MemberContributions;
}

/** Settings `tax.display.prices` / `tax.priceEntry` and the academy's VAT rate (basis points). */
export interface PriceDisplay {
  display: "inclusive" | "exclusive";
  entry: "net" | "gross";
  rateBps: number;
}

export interface BootstrapInput {
  /** `host`: the page's own hostname when it is a custom domain (rows 20.15 / 20.27). */
  hint?: { workspace?: string | null; invite?: string | null; host?: string | null };
  platform: ConfigPlatform;
  /** This build's version (semver or a build number). */
  version: string;
}

export interface ConfigApi {
  /** Public. Re-validates with the last ETag; a 304 resolves to the payload already held. */
  bootstrap(input: BootstrapInput): Promise<BootstrapConfig>;
  /** Signed in. Same ETag behaviour. */
  myConfig(): Promise<MemberConfig>;
}

// ── Versions and the update decision ─────────────────────────────────────────────────────────

// Semver-style: an optional pre-release (`-beta.1`) and/or build metadata (`+45`).
const VERSION = /^\d+(?:\.\d+){0,3}(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/** `1.2.3`, `1.2`, `45` (a build number) with an optional `-beta.1` / `+build` suffix. */
export const isVersion = (v: string): boolean => VERSION.test(v.trim());

function parts(v: string): number[] {
  const core = v.trim().split(/[-+]/)[0] ?? "";
  return core.split(".").map((n) => Number.parseInt(n, 10) || 0);
}

/** -1 / 0 / 1 on the numeric core (a suffix is ignored: `1.2.0-beta` = `1.2.0`). */
export function compareVersions(a: string, b: string): number {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/**
 * `force` below `forceUpdateBelow`, `notice` below `minimumVersion`, else `none` — monotonic: a
 * newer build never gets a stricter decision under the same policy (Property 11).
 */
export function updateDecision(
  version: string,
  policy: Pick<ReleasePolicy, "minimumVersion" | "forceUpdateBelow">,
): UpdateDecision {
  if (compareVersions(version, policy.forceUpdateBelow) < 0) return "force";
  if (compareVersions(version, policy.minimumVersion) < 0) return "notice";
  return "none";
}

// ── Built-in defaults (no config reachable, no cache) ───────────────────────────────────────

/** The locales the clients ship (QA pseudo-locales excluded). */
export const CONFIG_LOCALES: readonly string[] = ["en", "ar", "ru"];
export const CONFIG_DEFAULT_LOCALE = "en";

export const permissiveRelease = (platform: ConfigPlatform): ReleasePolicy => ({
  platform,
  minimumVersion: "0.0.0",
  forceUpdateBelow: "0.0.0",
  updateUrl: null,
});

/** What a client renders when it has never received a Bootstrap Config (Requirement 1.6). */
export function defaultBootstrap(env: AppEnv, platform: ConfigPlatform): BootstrapConfig {
  return {
    generatedAt: new Date(0).toISOString(),
    status: { state: "operational", message: null, until: null },
    release: permissiveRelease(platform),
    releases: CONFIG_PLATFORMS.map(permissiveRelease),
    updateDecision: "none",
    locales: { codes: [...CONFIG_LOCALES], default: CONFIG_DEFAULT_LOCALE },
    flags: { source: "defaults", values: { ...defaultFlags(env) } },
    academy: null,
  };
}

/**
 * The flags a client should use: the payload's values for keys this build knows, catalogue
 * defaults for keys the payload lacks (an older server). Keys this build doesn't know are dropped.
 */
export function clientFlags(env: AppEnv, payload: EffectiveFlags | null | undefined): FlagValues {
  const out: Record<string, FlagScalar> = { ...defaultFlags(env) };
  for (const [k, v] of Object.entries(payload?.values ?? {}))
    if (isFlagKey(k) && typeof v === FLAG_CATALOGUE[k].type) out[k] = v;
  return out as FlagValues;
}

/** The enabled module set from a Member Config, or null when it cannot be trusted (unavailable). */
export function memberModules(
  config: MemberConfig | null | undefined,
): ReadonlySet<ModuleKey> | null {
  if (!config || config.modules.status !== "ok") return null;
  return new Set(config.modules.enabled.filter((k): k is ModuleKey => isFlagKey(k)) as ModuleKey[]);
}

export type CapabilityKey = keyof typeof CAPABILITY_FLAGS;

/**
 * Whether the academy has a capability (plan entitlement ∩ flag). Without a usable Member Config
 * the answer is the catalogue default — display guidance only; the API decides on use.
 */
export function hasCapability(
  config: MemberConfig | null | undefined,
  key: CapabilityKey,
  env: AppEnv,
): boolean {
  if (config && config.modules.status === "ok") return config.modules.capabilities.includes(key);
  return defaultFlags(env)[key] === true;
}

// ── Cached Config: the offline rule ─────────────────────────────────────────────────────────

export const CONFIG_CACHE_MAX_AGE_MS = 7 * 86_400_000;
/** How long a client waits before retrying a failed bootstrap fetch with nothing cached. */
export const CONFIG_RETRY_MS = 30_000;
/** Foreground after at least this long in the background → re-validate both payloads. */
export const CONFIG_REVALIDATE_AFTER_MS = 5 * 60_000;
/** The update notice is shown at most once per this period. */
export const CONFIG_NOTICE_EVERY_MS = 86_400_000;

export interface Cached<T> {
  payload: T;
  /** Epoch ms the payload was received. */
  storedAt: number;
}

/**
 * What to render from (Property 10): the network answer when there is one; offline, a cache
 * no older than 7 days; else the built-in defaults with the "limited mode" notice.
 */
export function configRenderSource(input: {
  online: boolean;
  cachedAt: number | null;
  now: number;
}): { source: "network" | "cache" | "defaults"; limited: boolean } {
  if (input.online) return { source: "network", limited: false };
  if (input.cachedAt !== null && input.now - input.cachedAt <= CONFIG_CACHE_MAX_AGE_MS)
    return { source: "cache", limited: false };
  return { source: "defaults", limited: true };
}

/**
 * The update decision a client enforces: from the freshest policy it holds — live, else cached
 * (however old: a recorded force decision is honoured offline too, Requirement 6.4).
 */
export function clientUpdateDecision(
  version: string,
  live: BootstrapConfig | null | undefined,
  cached: BootstrapConfig | null | undefined,
): UpdateDecision {
  const policy = live?.release ?? cached?.release;
  return policy ? updateDecision(version, policy) : "none";
}

/** Whether the daily update notice is due (shown at `lastShownAt`, epoch ms, or never). */
export const updateNoticeDue = (lastShownAt: number | null, now: number): boolean =>
  lastShownAt === null || now - lastShownAt >= CONFIG_NOTICE_EVERY_MS;

// ── Analytics (Requirement 9.3) ─────────────────────────────────────────────────────────────

export type ConfigCacheAge = "none" | "lt_1h" | "lt_1d" | "lt_7d" | "gte_7d";

/** The cached payload's age as a bucket — never a timestamp. */
export function cacheAgeBucket(cachedAt: number | null, now: number): ConfigCacheAge {
  if (cachedAt === null) return "none";
  const age = now - cachedAt;
  if (age < 3_600_000) return "lt_1h";
  if (age < 86_400_000) return "lt_1d";
  if (age < CONFIG_CACHE_MAX_AGE_MS) return "lt_7d";
  return "gte_7d";
}
