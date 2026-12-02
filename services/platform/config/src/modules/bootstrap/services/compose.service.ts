import {
  businessTypeModules,
  CONFIG_DEFAULT_LOCALE,
  CONFIG_LOCALES,
  enabledModules,
  planCapabilities,
  planModules,
  updateDecision,
  type BootstrapConfig,
  type ConfigPlatform,
  type ConfigSection,
  type EffectiveFlags,
  type MemberConfig,
  type MemberContributions,
  type PlatformStatus,
  type ReleasePolicy,
  type TenantThemeInputWire,
  type UserAppearanceWire,
} from "@academorix/api";
import { warn } from "encore.dev/log";

import type { AuthData } from "#lib/auth-data";
import { envConfig } from "#lib/env-config";
import {
  resolveHint,
  toBranding,
  type AcademyProfileLike,
  type Hint,
  type HintOwners,
} from "./hints.service";

/*
 * The Composer: fans out to the owning services with a 2-second deadline each and assembles a
 * payload whose sections carry their own status (Requirement 2.6, Property 9). An owner that
 * fails or times out makes exactly its section `unavailable`; everything else is served. Each
 * owner call is an Encore service-to-service call, so the trace already has one span per owner
 * named after it (Requirement 9.1).
 */

export const OWNER_DEADLINE_MS = 2_000;

export type Settled<T> = { ok: true; value: T } | { ok: false; reason: "timeout" | "error" };

export async function withDeadline<T>(
  run: () => Promise<T>,
  ms = OWNER_DEADLINE_MS,
): Promise<Settled<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<Settled<T>>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, reason: "timeout" }), ms);
  });
  try {
    return await Promise.race([
      run().then(
        (value): Settled<T> => ({ ok: true, value }),
        (): Settled<T> => ({ ok: false, reason: "error" }),
      ),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// ── Bootstrap ──────────────────────────────────────────────────────────────────────────────

export interface BootstrapSources {
  status(): Promise<PlatformStatus>;
  releases(): Promise<ReleasePolicy[]>;
  flags(): Promise<EffectiveFlags>;
  owners: HintOwners;
}

export async function composeBootstrap(
  input: { platform: ConfigPlatform; version: string; hint: Hint | null },
  src: BootstrapSources,
  now = new Date(),
): Promise<BootstrapConfig> {
  // Status and release policy are not guessed: if they can't be read the request fails and the
  // client keeps its Cached Config (whose force decision still holds) — never a permissive
  // default that would let a blocked build through. Flags degrade to catalogue defaults.
  const [status, releases, flags, academy] = await Promise.all([
    src.status(),
    src.releases(),
    src.flags(),
    resolveHint(input.hint, src.owners),
  ]);
  const release = releases.find((r) => r.platform === input.platform)!;
  return {
    generatedAt: now.toISOString(),
    status,
    release,
    releases,
    updateDecision: updateDecision(input.version, release),
    locales: { codes: [...CONFIG_LOCALES], default: CONFIG_DEFAULT_LOCALE },
    flags,
    academy,
  };
}

// ── Member ─────────────────────────────────────────────────────────────────────────────────

export interface AcademyProfileFull extends AcademyProfileLike {
  defaultLocale: string | null;
  reportingCurrency: string;
  businessType: string;
  /** The modules an operator added to the business type for this academy (tenancy, ACA-2583). */
  typeModulesAdded: string[];
  theme: TenantThemeInputWire | null;
  timezone: string | null;
}

export interface PlanAnswer {
  plan: string | null;
  status: string | null;
  trialEndsAt: string | null;
  limits: Record<string, number | boolean | null> | null;
  usage: Record<string, number | null>;
}

export interface PaymentAnswer {
  connect: "none" | "pending" | "active" | "restricted";
  currencies: string[];
  methods: ("card" | "applePay" | "desk" | "wallet")[];
  prices: MemberConfig["payments"]["prices"];
}

/** The owners a Member Config is composed from (bound to ~encore/clients in api.ts). */
export interface MemberSources {
  flags(who: { tenantID: string | null; userID: string }): Promise<EffectiveFlags>;
  academyProfile(tenantId: string): Promise<AcademyProfileFull | null>;
  academyPlan(): Promise<PlanAnswer>;
  paymentConfig(): Promise<PaymentAnswer>;
  /** The member's Appearance Preference (identity), null until they save one. */
  appearance(): Promise<UserAppearanceWire | null>;
  /** Publishable key from non-secret configuration ("" = none). */
  publishableKey(): string;
  /**
   * The visible contribution ids (ADR 0084 section 5, behind `config.visibleContributions`).
   * Optional: a source set without it serves no `contributions` section, and every shell then
   * fails closed for the kinds that have moved.
   */
  contributions?(input: {
    enabledModules: readonly string[];
    flags: Readonly<Record<string, unknown>>;
    hasAcademy: boolean;
  }): MemberContributions;
}

/** The `contributions` section, only when the sources provide it (ADR 0084 section 5). */
function contributionsSection(
  src: MemberSources,
  input: {
    enabledModules: readonly string[];
    flags: Readonly<Record<string, unknown>>;
    hasAcademy: boolean;
  },
): { contributions?: MemberContributions } {
  return src.contributions ? { contributions: src.contributions(input) } : {};
}

const ok = (): ConfigSection => ({ status: "ok" });
const down = (reason: string): ConfigSection => ({ status: "unavailable", reason });
const PLAN_STATUSES = ["trialing", "active", "read_only"] as const;
type PlanStatus = (typeof PLAN_STATUSES)[number];
const asPlanStatus = (s: string | null): PlanStatus | null =>
  PLAN_STATUSES.find((x) => x === s) ?? null;

function noteFailures(sections: Record<string, Settled<unknown>>): void {
  const failed = Object.entries(sections).filter(([, s]) => !s.ok);
  if (failed.length)
    warn("config: member config served partially", {
      sections: failed.map(([k, s]) => `${k}:${s.ok ? "ok" : s.reason}`).join(","),
    });
}

export async function composeMember(
  auth: Pick<AuthData, "tenantID" | "userID">,
  src: MemberSources,
  now = new Date(),
): Promise<MemberConfig> {
  const flagsP = src.flags({ tenantID: auth.tenantID, userID: auth.userID });
  // Personal, not an academy section: a failed read is "none saved" — the device keeps its own.
  const appearanceP = withDeadline(() => src.appearance()).then((r) => (r.ok ? r.value : null));
  const onboarding: MemberConfig["onboarding"] = {
    ...down("not_provided"),
    personal: null,
    academy: null,
  };
  const localeDefault = (l: string | null | undefined) =>
    l && CONFIG_LOCALES.includes(l) ? l : CONFIG_DEFAULT_LOCALE;
  const localeOf = (l: string | null | undefined, section: ConfigSection) => ({
    ...section,
    default: localeDefault(l),
    supported: [...CONFIG_LOCALES],
    digits: "latn" as const,
  });

  if (!auth.tenantID) {
    const [flags, appearance] = await Promise.all([flagsP, appearanceP]);
    const none = down("no_academy");
    return {
      generatedAt: now.toISOString(),
      academy: null,
      modules: { ...none, enabled: [], capabilities: [] },
      plan: {
        ...none,
        plan: null,
        planStatus: null,
        trialEndsAt: null,
        readOnly: false,
        limits: null,
        usage: {},
        modules: [],
        capabilities: [],
      },
      payments: {
        ...none,
        publishableKey: null,
        connect: "none",
        currencies: [],
        methods: [],
        prices: null,
      },
      locale: localeOf(null, ok()),
      flags: { ...ok(), ...flags },
      onboarding,
      appearance,
      ...contributionsSection(src, { enabledModules: [], flags: flags.values, hasAcademy: false }),
    };
  }

  const tenantID = auth.tenantID;
  const [profile, plan, pay, flags, appearance] = await Promise.all([
    withDeadline(() => src.academyProfile(tenantID)),
    withDeadline(() => src.academyPlan()),
    withDeadline(() => src.paymentConfig()),
    flagsP,
    appearanceP,
  ]);
  noteFailures({ tenancy: profile, plan, commerce: pay });

  const allowedModules = plan.ok ? planModules(plan.value.plan) : [];
  // The business type narrows the plan's modules (D-1), plus the modules an operator added to the
  // type for this academy (tenancy's list, the server's own rule: ACA-2583); never a raw stored
  // flag override. Unknown while tenancy is down → plan only, as the server's moduleFlag.
  const typeModules =
    profile.ok && profile.value
      ? businessTypeModules(
          profile.value.businessType,
          allowedModules,
          profile.value.typeModulesAdded,
        )
      : allowedModules;
  const allowedCaps = plan.ok ? planCapabilities(plan.value.plan) : [];
  const status = plan.ok ? asPlanStatus(plan.value.status) : null;
  const key = src.publishableKey();
  const enabled = plan.ok ? enabledModules(typeModules, flags.values) : [];

  return {
    generatedAt: now.toISOString(),
    academy: profile.ok
      ? {
          ...ok(),
          id: tenantID,
          branding: profile.value ? toBranding(profile.value) : null,
          theme: profile.value?.theme ?? null,
          timezone: profile.value?.timezone ?? null,
          currency: profile.value?.reportingCurrency ?? null,
        }
      : {
          ...down(profile.reason),
          id: tenantID,
          branding: null,
          theme: null,
          timezone: null,
          currency: null,
        },
    modules: plan.ok
      ? {
          ...ok(),
          enabled,
          capabilities: enabledModules(allowedCaps, flags.values),
        }
      : { ...down(plan.reason), enabled: [], capabilities: [] },
    plan: plan.ok
      ? {
          ...ok(),
          plan: plan.value.plan,
          planStatus: status,
          trialEndsAt: plan.value.trialEndsAt,
          readOnly: status === "read_only",
          limits: plan.value.limits,
          usage: plan.value.usage,
          modules: allowedModules,
          capabilities: allowedCaps,
        }
      : {
          ...down(plan.reason),
          plan: null,
          planStatus: null,
          trialEndsAt: null,
          readOnly: false,
          limits: null,
          usage: {},
          modules: [],
          capabilities: [],
        },
    payments: pay.ok
      ? { ...ok(), publishableKey: key || null, ...pay.value }
      : {
          ...down(pay.reason),
          publishableKey: null,
          connect: "none",
          currencies: [],
          methods: [],
          prices: null,
        },
    locale: profile.ok
      ? localeOf(profile.value?.defaultLocale, ok())
      : localeOf(null, down(profile.reason)),
    flags: { ...ok(), ...flags },
    onboarding,
    appearance,
    ...contributionsSection(src, {
      enabledModules: enabled,
      flags: flags.values,
      hasAcademy: true,
    }),
  };
}

/** The publishable key from this environment's non-secret configuration. */
export const configuredPublishableKey = (): string => envConfig().stripePublishableKey;
