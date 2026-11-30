import { api } from "encore.dev/api";
import { randomUUID } from "node:crypto";

import { guard, coded } from "#lib/errors";
import { hit } from "#lib/rate-limit";
import {
  AI_PLATFORM_OFF,
  inferenceGeo,
  logFailure,
  platformAiOn,
  rememberModel,
  routedModel,
} from "./api.action";
import { callCounter } from "../../../infra/cache";
import { DEFAULT_PROVIDER, PROVIDER_SECRET, providerConfigured } from "../services/config.service";
import { engineFor, type EngineUsage } from "../functions/engine.function";
import {
  addPlatformSpend,
  assertMonthlyBudget,
  assertPublicDailyCap,
} from "../services/budget.service";
import { AiPlatformUsageRow } from "../../../database/entities/entities";
import { capabilityOff } from "../listeners/ledger.listener";
import { getOrm } from "../../../database/orm";
import {
  PLATFORM_HOURLY,
  PLATFORM_MAX_OUTPUT,
  platformRefusal,
  type PlatformBucket,
} from "../functions/platform-rule.function";
import { costMicros, meteredTokens } from "../functions/prices.function";
import { redactPii } from "../functions/redact.function";
import { tierOf } from "../functions/routing.function";

/*
 * `ai.generatePlatform` (internal): one model call for no academy — the operator's assist and the
 * public help chat (platform-rule.ts). The same engine guarantees as every call: the platform kill
 * switch (`ai.engine`) and the operator's per-capability switch first, the Claude API only (no
 * Bedrock), inference geography from the operator flag, PII redaction of everything sent, no
 * tools, the platform's monthly spend ceiling and (public bucket) the daily cap (budget.ts). The
 * caller checks its own feature flag (`ai.operator.assist`, `ai.publicHelp`) and who
 * may ask before calling. Metered in `ai_platform_usage` (counts only), never in an academy's
 * credits.
 */

export interface PlatformGenerateRequest {
  bucket: string;
  capability: string;
  system: string;
  prompt: string;
  maxOutputTokens?: number;
  /** "main" (default) or "small" / "fast" (the small model, only with the operator's routing flag on). */
  tier?: string;
}

export interface PlatformGenerateResult {
  id: string;
  text: string;
  provider: string;
  model: string;
  aiGenerated: boolean;
}

async function meter(
  bucket: PlatformBucket,
  capability: string,
  e: { provider: string; model: string },
  geo: string,
  usage: EngineUsage,
  outcome: "ok" | "error",
): Promise<string> {
  const id = randomUUID();
  const em = (await getOrm()).em.fork();
  const cost = costMicros(e.model, meteredTokens(usage), { provider: e.provider, geo }).costMicros;
  em.create(AiPlatformUsageRow, {
    id,
    bucket,
    capability,
    provider: e.provider,
    model: e.model,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    costMicros: cost,
    outcome,
    createdAt: new Date(),
  });
  await em.flush();
  await addPlatformSpend(cost);
  return id;
}

export const generatePlatform = api(
  { expose: false, method: "POST", path: "/internal/ai/platform-generate" },
  async (req: PlatformGenerateRequest): Promise<PlatformGenerateResult> =>
    guard(async () => {
      const why = platformRefusal(req);
      if (why) throw coded.invalidArgument("ai_platform_invalid_input", why);
      const bucket = req.bucket as PlatformBucket;
      if (!(await platformAiOn()))
        throw coded.failedPrecondition("ai_platform_off", AI_PLATFORM_OFF);
      if (await capabilityOff(req.capability))
        throw coded.failedPrecondition("ai_platform_off", AI_PLATFORM_OFF);
      const provider = DEFAULT_PROVIDER;
      if (!providerConfigured(provider))
        throw coded.failedPrecondition(
          "ai_provider_not_configured",
          `AI provider ${provider} is not configured: set the ${PROVIDER_SECRET[provider]} secret`,
        );
      // The platform's monthly spend ceiling, and the public chat's own daily cap (budget.ts).
      await assertMonthlyBudget();
      if (bucket === "public") await assertPublicDailyCap();
      await hit(
        callCounter,
        { bucket: `ai-platform-${bucket}`, max: PLATFORM_HOURLY[bucket], windowMs: 3_600_000 },
        bucket,
      );
      const { model } = await routedModel(provider, tierOf(req.tier), req.capability);
      const geo = await inferenceGeo();
      const engine = engineFor(provider, model, geo);
      const system = redactPii(req.system).text;
      const prompt = redactPii(req.prompt).text;
      const maxOutputTokens = Math.min(
        Math.max(64, Math.trunc(req.maxOutputTokens ?? PLATFORM_MAX_OUTPUT[bucket])),
        PLATFORM_MAX_OUTPUT[bucket],
      );
      let res: Awaited<ReturnType<typeof engine.generate>>;
      try {
        res = await engine.generate({ system, prompt, maxOutputTokens });
      } catch (e) {
        const err = logFailure(e, engine, req.capability);
        await meter(
          bucket,
          req.capability,
          engine,
          geo,
          { inputTokens: 0, outputTokens: 0 },
          "error",
        );
        throw err;
      }
      void rememberModel(engine.provider, engine.model, "callable", 200);
      const id = await meter(bucket, req.capability, engine, geo, res.usage, "ok");
      return {
        id,
        text: res.text.trim(),
        provider: engine.provider,
        model: engine.model,
        aiGenerated: true,
      };
    }),
);
