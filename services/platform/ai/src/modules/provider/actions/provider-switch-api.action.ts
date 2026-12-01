import { AI_NOTICE_VERSION } from "@academorix/domain";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { config } from "~encore/clients";

import { coded, guard } from "#lib/errors";
import {
  BEDROCK_OFFERS,
  BEDROCK_REGION,
  MODEL_TIER_ALLOW,
  MODEL_TIER_DEFAULT,
  type ModelTier,
  bedrockAreaOf,
  bedrockRegionFrom,
  tierModelFrom,
} from "../../ai/functions/bedrock-policy.function";
import { bedrockRouteOpen, liveLegalVersion } from "../../ai/functions/bedrock-route-gate.function";
import { operatorOnly } from "../../credits/actions/credits-api.action";
import {
  BEDROCK_NOTICE_FROM,
  defaultProviderFrom,
  environmentDefaultProvider,
  flagOnFromStore,
  noticeNamesBedrock,
  type AiProviderId,
} from "../functions/provider-policy.function";
import {
  bedrockRouteProblems,
  switchChanges,
  switchFromOverrides,
  switchOf,
  switchProblems,
  switchRefusal,
  switchVersion,
  switchWrites,
  type OpsProviderSwitch,
  type SwitchChange,
  type SwitchFlagWrite,
  type TierModels,
} from "../functions/provider-switch.function";

/*
 * The Ops provider switch's server side in this service (ACA-1386): the rules live with the
 * provider policy they feed (provider-switch.ts), so support's Ops endpoints
 * (`GET` / `PUT /support/operator/ai/provider-switch`) ask here and write nothing about AI
 * themselves. Internal; platform operators only (roster flag + second factor, never inside a
 * support session), like `aiOperatorSpend`. It reads the global flag overrides and, for a write,
 * checks the proposed switch and answers the flag writes in their safe order; support makes the
 * writes (config keeps each in its override history) and writes the operator trail.
 */

/** One allow-list entry (ACA-1383): a model in a Region, with the area the Region is in. */
export interface ProviderSwitchOffer {
  model: string;
  region: string;
  /** The area the Region is in (bedrock-policy.ts `BEDROCK_AREAS`, written out for the wire). */
  area: "eu" | "us" | "uae" | null;
}

/** What the screen needs to explain the switch (read-only). */
export interface ProviderSwitchRules {
  /** The AI notice in force, and the first version that names Amazon Bedrock. */
  noticeVersion: string;
  bedrockNoticeFrom: string;
  /** Bedrock may be switched on at all (the notice names it). */
  noticeNamesBedrock: boolean;
  /** The allow-list: a model runs only in a Region where it has an offer. */
  offers: ProviderSwitchOffer[];
  /** The model tiers (ACA-2616; vision: Idris r2): each tier's allowed models and its default. */
  tiers: { deep: TierRule; main: TierRule; fast: TierRule; vision: TierRule };
  defaultRegion: string;
  /** The provider this environment follows while `ai.provider.default` has no override. */
  environmentDefault: AiProviderId;
}

/** One tier's allow-list and default model. */
export interface TierRule {
  allowed: string[];
  defaultModel: string;
}

/** What runs right now, as the engine reads it (with the notice and every fallback applied). */
export interface ProviderSwitchEffective {
  /** The flag was read from the store and is on (a store outage reads as off). */
  bedrockFlagOn: boolean;
  /** Bedrock may be used: the flag is on AND the notice names Bedrock. */
  bedrockAllowed: boolean;
  /** The provider an academy on "Platform default" runs on. */
  platformProvider: AiProviderId;
  /** Each tier's Bedrock model and the Region calls would use; null when the stored value is refused. */
  tierModels: {
    deep: string | null;
    main: string | null;
    fast: string | null;
    vision: string | null;
  };
  bedrockRegion: string | null;
}

export interface ProviderSwitchPlanRequest {
  /** The switch to check and plan; absent for a read. */
  next?: OpsProviderSwitch;
  /** The version `next` was made from; a different stored version answers `aborted`. */
  version?: string;
}

export interface ProviderSwitchPlan {
  /** The stored switch (global overrides) and its opaque version. */
  current: OpsProviderSwitch;
  version: string;
  rules: ProviderSwitchRules;
  effective: ProviderSwitchEffective;
  /** For a write: the flag writes in their safe order (empty = nothing changes). */
  writes: SwitchFlagWrite[];
  /** For a write: the audit diff, ids and enums only. */
  changes: SwitchChange[];
}

const EFFECTIVE_KEYS = [
  "ai.provider.bedrock",
  "ai.provider.default",
  "ai.model.deep",
  "ai.model.main",
  "ai.model.fast",
  "ai.model.vision",
  "ai.bedrock.region",
];

const ruleOf = (tier: ModelTier): TierRule => ({
  allowed: [...MODEL_TIER_ALLOW[tier]],
  defaultModel: MODEL_TIER_DEFAULT[tier],
});

export const aiProviderSwitchPlan = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/provider-switch/plan" },
  async (req: ProviderSwitchPlanRequest): Promise<ProviderSwitchPlan> =>
    guard(async () => {
      operatorOnly();
      const [{ overrides }, values] = await Promise.all([
        config.listFlagOverrides({ layer: "global" }),
        config.capabilityValues({ keys: EFFECTIVE_KEYS }),
      ]);
      const bedrockFlagOn = flagOnFromStore({
        on: values.on["ai.provider.bedrock"] === true,
        source: values.source,
      });
      // Bedrock with no global override follows the environment's default (always on in staging
      // and production, owner ruling 30 Nov 2026): the effective value read above.
      const current = switchFromOverrides(overrides, bedrockFlagOn);
      const version = switchVersion(current);
      const envName = appMeta().environment.name;
      // Bedrock in every environment since ACA-2892 (it no longer reads the environment name).
      const environmentDefault = environmentDefaultProvider();
      const namesBedrock = noticeNamesBedrock(AI_NOTICE_VERSION);
      const legalVersion = liveLegalVersion();
      // As the engine decides it (api.ts `bedrockAllowed`), the AI route gate included.
      const bedrockAllowed =
        namesBedrock &&
        bedrockFlagOn &&
        bedrockRouteOpen(envName, { region: values.text["ai.bedrock.region"], legalVersion });
      const tierModels: TierModels = {
        deep: tierModelFrom("deep", values.text["ai.model.deep"]),
        main: tierModelFrom("main", values.text["ai.model.main"]),
        fast: tierModelFrom("fast", values.text["ai.model.fast"]),
        vision: tierModelFrom("vision", values.text["ai.model.vision"]),
      };
      const plan: ProviderSwitchPlan = {
        current,
        version,
        rules: {
          noticeVersion: AI_NOTICE_VERSION,
          bedrockNoticeFrom: BEDROCK_NOTICE_FROM,
          noticeNamesBedrock: namesBedrock,
          offers: BEDROCK_OFFERS.map((o) => ({
            model: o.model,
            region: o.region,
            area: bedrockAreaOf(o.region),
          })),
          tiers: {
            deep: ruleOf("deep"),
            main: ruleOf("main"),
            fast: ruleOf("fast"),
            vision: ruleOf("vision"),
          },
          defaultRegion: BEDROCK_REGION,
          environmentDefault,
        },
        effective: {
          bedrockFlagOn,
          bedrockAllowed,
          platformProvider: bedrockAllowed
            ? defaultProviderFrom(values.text["ai.provider.default"], environmentDefault)
            : "anthropic",
          tierModels: { ...tierModels },
          bedrockRegion: bedrockRegionFrom(values.text["ai.bedrock.region"]),
        },
        writes: [],
        changes: [],
      };
      if (!req.next) return plan;
      if (req.version !== undefined && req.version !== version)
        throw coded.aborted(
          "ai_provider_switch_stale",
          "the provider switch changed since it was read: reload and try again",
        );
      const next = switchOf(req.next);
      const [problem] = [
        ...switchProblems(next, AI_NOTICE_VERSION, tierModels),
        ...bedrockRouteProblems(next, legalVersion),
      ];
      if (problem) {
        const r = switchRefusal(problem, next, tierModels, legalVersion);
        throw coded.failedPrecondition(r.code, r.message);
      }
      return {
        ...plan,
        writes: switchWrites(current, next),
        changes: switchChanges(current, next),
      };
    }),
);
