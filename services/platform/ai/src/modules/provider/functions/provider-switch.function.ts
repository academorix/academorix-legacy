/*
 * The Ops provider switch (ACA-1386, AI-D8): what a Platform Operator may set for Academorix AI's
 * provider, as ONE audited change over the global flags `provider-policy.ts` already reads per
 * call. Pure (no database, flag service or provider), so every rule is tested without Encore.
 *
 *   bedrock          `ai.provider.bedrock`: Amazon Bedrock may be used at all. Always on in staging
 *                    and production by default (owner ruling, 30 Nov 2026, ACA-2892), off in
 *                    development; an operator's global off is the incident kill switch. Turning it
 *                    on is REFUSED while the current AI notice does not name
 *                    Bedrock (`noticeNamesBedrock`): nothing goes to a processor or a country the
 *                    academies and the guardians were never told about. Even when on, the
 *                    provider policy still checks the notice on every call (`bedrock_off`).
 *   platformDefault  `ai.provider.default` ("anthropic" | "bedrock"); null = no override, so the
 *                    environment's default applies (`environmentDefaultProvider`, ACA-2132).
 *   byCapability     `ai.provider.byCapability`, product capability → provider; empty = none.
 *   bedrockRegion    `ai.bedrock.region`; null = the default (eu-north-1).
 *
 * The Bedrock models are the tier flags (`ai.model.deep` / `.main` / `.fast`, ACA-2616, and
 * `ai.model.vision`, Idris r2), set
 * on Ops → Flags, not here. The Region must be on the ACA-1383 allow-list (bedrock-policy.ts
 * `BEDROCK_OFFERS`) and every tier's model in effect must be offered in it, whether Bedrock is on
 * or not: a Region the engine would refuse for some tier on every call is refused when it is saved
 * instead. There is no second spend cap here: spend stays ACA-2132's budget.
 *
 * The order of the writes is part of the rule: switching Bedrock OFF is written first and ON last,
 * so a half-applied change (one flag write failed) never runs Bedrock on a Region or default the
 * operator had not finished choosing.
 *
 * The AI route gate (ACA-2523, reshaped by ACA-2616 r3; bedrock-route-gate.ts): turning Bedrock on
 * is also refused unless the legal text in force names the Region it would run in (legal v1.0 and
 * v1.0.1: eu-north-1 only), and refused outright while the legal version in force has no approved
 * list (`bedrockRouteProblems`). The switch is the one door for its flags: the operator console's
 * generic flag write refuses them (`switchOnlyWrite`), except switching Bedrock off.
 */
import type { ErrorCode } from "@academorix/domain";
import { createHash } from "node:crypto";

import {
  bedrockOffered,
  bedrockOfferRefused,
  bedrockRegionFrom,
  bedrockRegionRefused,
  tierModelFrom,
  tierModelRefused,
  tierProblem,
  BEDROCK_REGION,
  MODEL_TIER_FLAG,
  MODEL_TIERS,
  type ModelTier,
} from "../../ai/functions/bedrock-policy.function";
import {
  liveLegalVersion,
  routeOf,
  routeRefusal,
  routeRefusalOf,
} from "../../ai/functions/bedrock-route-gate.function";
import {
  byCapabilityFrom,
  CAPABILITY_KEY,
  MAX_CAPABILITY_OVERRIDES,
  noticeNamesBedrock,
  providerOf,
  type AiProviderId,
} from "./provider-policy.function";

/** A global flag the switch writes (written out: it travels on the wire). */
export type SwitchKey =
  | "ai.provider.bedrock"
  | "ai.provider.default"
  | "ai.provider.byCapability"
  | "ai.bedrock.region";

/** The flags the switch writes, in the order they are listed on the screen. */
export const SWITCH_KEYS: readonly SwitchKey[] = [
  "ai.provider.bedrock",
  "ai.provider.default",
  "ai.provider.byCapability",
  "ai.bedrock.region",
];

/** Each tier's model in effect (the tier flags read through `tierModelFrom`; null = refused). */
export type TierModels = Readonly<Record<ModelTier, string | null>>;

/** The switch as stored: the global overrides of `SWITCH_KEYS` (null = no override). */
export interface OpsProviderSwitch {
  /**
   * `ai.provider.bedrock` is on: its global override when it is a boolean, else the environment's
   * default (on in staging and production, off in development).
   */
  bedrock: boolean;
  /** `ai.provider.default`, or null to follow the environment's default. */
  platformDefault: AiProviderId | null;
  /** `ai.provider.byCapability`: capability → provider (empty = none). */
  byCapability: Record<string, AiProviderId>;
  /** `ai.bedrock.region`, or null for the default Region. */
  bedrockRegion: string | null;
}

/** One flag write of a change: a value, or null to remove the override. */
export interface SwitchFlagWrite {
  key: SwitchKey;
  value: boolean | string | null;
}

/** One line of the audit diff: ids and enums only (a provider, a Region, a capability). */
export interface SwitchChange {
  field: SwitchKey;
  before: boolean | string | null;
  after: boolean | string | null;
}

/**
 * What `switchProblems` checks: a switch whose provider values are still unchecked text (a write
 * body as it arrived). Every `OpsProviderSwitch` is one.
 */
export type SwitchInput = Omit<OpsProviderSwitch, "platformDefault" | "byCapability"> & {
  platformDefault: string | null;
  byCapability: Readonly<Record<string, string>>;
};

/** Why a switch is refused (a stable code each; `switchRefusal` words it). */
export type SwitchProblem =
  | "bedrock_notice_first"
  | "bedrock_region_not_approved"
  | "legal_version_unknown"
  | "region_refused"
  | "tier_not_in_region"
  | "default_invalid"
  | "capability_invalid";

const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

/**
 * The stored switch from the global overrides (`config.listFlagOverrides({ layer: "global" })`).
 * `bedrockDefault` is `ai.provider.bedrock` as the environment reads it with no global override
 * (its catalogue default: on in staging and production): Bedrock without a boolean override follows
 * it, so the screen never shows Bedrock off where it runs.
 */
export function switchFromOverrides(
  overrides: readonly { key: string; value: boolean | number | string | null }[],
  bedrockDefault = false,
): OpsProviderSwitch {
  const v = new Map(overrides.map((o) => [o.key, o.value]));
  const byCapability = v.get("ai.provider.byCapability");
  const bedrock = v.get("ai.provider.bedrock");
  return {
    bedrock: typeof bedrock === "boolean" ? bedrock : bedrockDefault,
    platformDefault: providerOf(v.get("ai.provider.default")),
    byCapability: byCapabilityFrom(typeof byCapability === "string" ? byCapability : ""),
    bedrockRegion: text(v.get("ai.bedrock.region")),
  };
}

/** The per-capability map as the flag stores it: keys sorted, "" for none. */
export function byCapabilityText(map: Readonly<Record<string, string>>): string {
  const keys = Object.keys(map).sort();
  return keys.length === 0 ? "" : JSON.stringify(Object.fromEntries(keys.map((k) => [k, map[k]])));
}

/** Each flag's value in the switch (`null` = no override). */
function valuesOf(s: OpsProviderSwitch): Record<SwitchKey, boolean | string | null> {
  return {
    "ai.provider.bedrock": s.bedrock,
    "ai.provider.default": s.platformDefault,
    "ai.provider.byCapability": byCapabilityText(s.byCapability) || null,
    "ai.bedrock.region": text(s.bedrockRegion),
  };
}

/**
 * An opaque version of the stored switch (optimistic lock): a write names the version it was made
 * from, and a stale one answers `aborted` so the screen reloads instead of overwriting a colleague.
 */
export function switchVersion(s: OpsProviderSwitch): string {
  const v = valuesOf(s);
  return createHash("sha256")
    .update(JSON.stringify(SWITCH_KEYS.map((k) => v[k])))
    .digest("hex")
    .slice(0, 16);
}

/** The first tier whose model in effect is not offered in `region` (or refused), else null. */
export function tierOutOfRegion(tiers: TierModels, region: string): ModelTier | null {
  for (const t of MODEL_TIERS) {
    const m = tiers[t];
    if (m === null || tierProblem(t, m, region) !== null) return t;
  }
  return null;
}

/**
 * What is wrong with `next`, in the order the screen shows it (empty = it may be saved).
 * `noticeVersion` is the AI notice in force (`AI_NOTICE_VERSION`); `tiers` each tier's model in
 * effect (the Region must offer every one of them).
 */
export function switchProblems(
  next: SwitchInput,
  noticeVersion: string | null | undefined,
  tiers: TierModels,
): SwitchProblem[] {
  const problems: SwitchProblem[] = [];
  if (next.bedrock && !noticeNamesBedrock(noticeVersion)) problems.push("bedrock_notice_first");
  const region = bedrockRegionFrom(next.bedrockRegion);
  if (region === null) problems.push("region_refused");
  if (region !== null && tierOutOfRegion(tiers, region) !== null)
    problems.push("tier_not_in_region");
  if (next.platformDefault !== null && providerOf(next.platformDefault) === null)
    problems.push("default_invalid");
  const entries = Object.entries(next.byCapability);
  if (
    entries.length > MAX_CAPABILITY_OVERRIDES ||
    entries.some(([k, p]) => !CAPABILITY_KEY.test(k) || providerOf(p) === null)
  )
    problems.push("capability_invalid");
  return problems;
}

/**
 * The AI route gate (bedrock-route-gate.ts): what stops `next` from turning Bedrock on, given the
 * legal version in force (`liveLegalVersion()`): a Region its text does not name, or a version
 * with no approved list. Empty while Bedrock stays off, so the rest of the switch can always be
 * saved and Bedrock can always be switched off.
 */
export function bedrockRouteProblems(
  next: SwitchInput,
  legalVersion: string | null | undefined,
): SwitchProblem[] {
  if (!next.bedrock) return [];
  const refusal = routeRefusal(routeOf("bedrock", next.bedrockRegion, ""), legalVersion);
  if (refusal === "legal_version_unknown") return ["legal_version_unknown"];
  return refusal === "route_not_approved" ? ["bedrock_region_not_approved"] : [];
}

/**
 * A write through the operator console's generic flag door that only the switch may make: any of
 * `SWITCH_KEYS`, except switching Bedrock off with an explicit false (the incident kill switch).
 * Removing the Bedrock override is the switch's too: it turns Bedrock back on in staging and
 * production (the catalogue default since the owner's ruling of 30 Nov 2026). The switch holds
 * the checks and the safe write order.
 */
export function switchOnlyWrite(key: string, value: boolean | number | string | null): boolean {
  if (!SWITCH_KEYS.some((k) => k === key)) return false;
  return !(key === "ai.provider.bedrock" && value === false);
}

/**
 * Why an operator's write of `ai.provider.bedrock` at an academy or user layer is refused, or
 * null (owner ruling, 30 Nov 2026): Bedrock is always on in staging and production and no academy
 * or user override can turn it off; only the platform-wide (global) override can, for incidents.
 * Config refuses such a write too (the flag is not overridable there); this words it plainly.
 */
export function bedrockLayerRefusal(key: string, layer: string): string | null {
  return key === "ai.provider.bedrock" && layer !== "global" ? BEDROCK_PLATFORM_ONLY : null;
}

/** The plain refusal of an academy or user override of `ai.provider.bedrock`. */
export const BEDROCK_PLATFORM_ONLY =
  "Amazon Bedrock is always on in staging and production: no academy or user override can turn it off. Only the platform-wide switch turns it off, for incidents.";

/** The generic flag door's refusal for a `switchOnlyWrite`. */
export const SWITCH_ONLY_WRITE =
  "this AI provider flag is set through the Ops provider switch only (Ops → AI provider)";

/**
 * The refusal's stable error code and its English sentence (the screen words its own). A route
 * refusal names the legal version in force and the Regions its text allows (`legalVersion`).
 */
export function switchRefusal(
  problem: SwitchProblem,
  next: OpsProviderSwitch,
  tiers: TierModels,
  legalVersion: string | null | undefined = liveLegalVersion(),
): { code: ErrorCode; message: string } {
  const region = next.bedrockRegion ?? BEDROCK_REGION;
  switch (problem) {
    case "bedrock_notice_first":
      return { code: "ai_bedrock_notice_first", message: BEDROCK_SWITCH_NOTICE_FIRST };
    case "bedrock_region_not_approved":
    case "legal_version_unknown":
      return (
        routeRefusalOf(routeOf("bedrock", next.bedrockRegion, ""), legalVersion) ?? {
          code: "ai_bedrock_route_region_refused",
          message: `Amazon Bedrock can't be switched on in ${region}`,
        }
      );
    case "region_refused":
      return { code: "ai_bedrock_region_refused", message: bedrockRegionRefused(region) };
    case "tier_not_in_region": {
      const tier = tierOutOfRegion(tiers, region) ?? "main";
      const model = tiers[tier] ?? "";
      return {
        code: "ai_bedrock_model_not_in_region",
        message: `the ${tier} tier: ${bedrockOfferRefused(model, region)}`,
      };
    }
    case "default_invalid":
      return {
        code: "ai_provider_must_be_bedrock_or_anthropic",
        message: "the platform provider must be anthropic or bedrock",
      };
    case "capability_invalid":
      return {
        code: "ai_provider_switch_capability_invalid",
        message: `per-capability providers: at most ${MAX_CAPABILITY_OVERRIDES} capabilities, each a lowercase name mapped to anthropic or bedrock`,
      };
  }
}

/** Switching Bedrock on while the AI notice does not name it. */
export const BEDROCK_SWITCH_NOTICE_FIRST =
  "Amazon Bedrock can't be switched on until the Academorix AI notice names it: Academorix AI runs on the Claude API";

/**
 * The flag writes that turn `before` into `next`, only the keys that change, in a safe order:
 * Bedrock OFF first, Bedrock ON last. Switching Bedrock off writes an explicit false, so the
 * switch stays off whatever a catalogue default later says.
 */
export function switchWrites(
  before: OpsProviderSwitch,
  next: OpsProviderSwitch,
): SwitchFlagWrite[] {
  const b = valuesOf(before);
  const n = valuesOf(next);
  const rest = SWITCH_KEYS.filter((k) => k !== "ai.provider.bedrock" && b[k] !== n[k]).map(
    (key): SwitchFlagWrite => ({ key, value: n[key] }),
  );
  if (before.bedrock === next.bedrock) return rest;
  const flip: SwitchFlagWrite = { key: "ai.provider.bedrock", value: next.bedrock };
  return next.bedrock ? [...rest, flip] : [flip, ...rest];
}

/** The audit diff of a change: one line per flag that changes, ids and enums only. */
export function switchChanges(before: OpsProviderSwitch, next: OpsProviderSwitch): SwitchChange[] {
  const b = valuesOf(before);
  const n = valuesOf(next);
  return SWITCH_KEYS.filter((k) => b[k] !== n[k]).map((field) => ({
    field,
    before: b[field],
    after: n[field],
  }));
}

/** The switch a write body describes, trimmed (an empty Region is the default). */
export function switchOf(body: OpsProviderSwitch): OpsProviderSwitch {
  return {
    bedrock: body.bedrock === true,
    platformDefault: body.platformDefault ?? null,
    byCapability: { ...body.byCapability },
    bedrockRegion: text(body.bedrockRegion),
  };
}

/**
 * The operator console's generic flag door for a tier flag (`ai.model.deep` / `.main` / `.fast` /
 * `.vision`, Ops → Flags → AI model tiers, ACA-2616): config checks the value is on the tier's allow-list; this
 * also refuses a model not offered (so not priced) in the Region in effect (`regionValue`, the
 * `ai.bedrock.region` flag), so a save the engine would refuse on every call is refused at once.
 * Removing the override (null) means the tier's default, checked the same way. Null for any other
 * key, a non-text value (config's type check), or a refused stored Region (the engine refuses
 * Bedrock on its Region already).
 */
export function tierWriteRefusal(
  key: string,
  value: boolean | number | string | null,
  regionValue: string | null | undefined,
): { code: ErrorCode; message: string } | null {
  const tier = MODEL_TIERS.find((t) => MODEL_TIER_FLAG[t] === key);
  if (!tier || (value !== null && typeof value !== "string")) return null;
  const model = tierModelFrom(tier, value);
  if (model === null)
    return {
      code: "ai_bedrock_model_refused",
      message: tierModelRefused(tier, String(value).trim()),
    };
  const region = bedrockRegionFrom(regionValue);
  if (region === null || bedrockOffered(model, region)) return null;
  return {
    code: "ai_bedrock_model_not_in_region",
    message: `the ${tier} tier: ${bedrockOfferRefused(model, region)}`,
  };
}
