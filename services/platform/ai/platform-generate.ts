import { api } from "encore.dev/api";
import { randomUUID } from "node:crypto";

import { guard, coded } from "../../lib/errors";
import { hit } from "../../lib/rate-limit";
import {
  AI_PLATFORM_OFF,
  inferenceGeo,
  logFailure,
  platformAiOn,
  rememberModel,
  routedModel,
} from "./api";
import { callCounter } from "./cache";
import { DEFAULT_PROVIDER, PROVIDER_SECRET, providerConfigured } from "./config";
import { engineFor, type EngineUsage } from "./engine";
import { addPlatformSpend, assertMonthlyBudget, assertPublicDailyCap } from "./budget";
import { AiPlatformUsageRow } from "./entities";
import { capabilityOff } from "./ledger";
import { getOrm } from "./orm";
import {
  PLATFORM_HOURLY,
  PLATFORM_MAX_OUTPUT,
  platformRefusal,
  type PlatformBucket,
} from "./platform-rule";
import { costMicros, meteredTokens } from "./prices";
import { redactPii } from "./redact";
import { routeOf } from "./bedrock-route-gate";
import { assertTenantResidency } from "./residency-gate";
import { tierOf } from "./routing";

/*
 * `ai.generatePlatform` (internal): one model call for no academy — the operator's assist and the
 * public help chat (platform-rule.ts). The same engine guarantees as every call: the platform kill
 * switch (`ai.engine`) and the operator's per-capability switch first, the Claude API only (no
 * Bedrock), inference geography from the operator flag, PII redaction of everything sent, no
 * tools, the platform's monthly spend ceiling and (public bucket) the daily cap (budget.ts). The
 * caller checks its own feature flag (`ai.operator.assist`, `ai.publicHelp`) and who
 * may ask before calling. Metered in `ai_platform_usage` (counts only), never in an academy's
 * credits. A call about one academy's data names it (`tenantId`; platform-rule.ts
 * `ACADEMY_DATA_CAPABILITIES` must): its data region is checked like every academy call
 * (ACA-2747 D3, residency-gate.ts `assertTenantResidency`) before anything is spent or sent.
 */

export interface PlatformGenerateRequest {
  bucket: string;
  capability: string;
  system: string;
  prompt: string;
  maxOutputTokens?: number;
  /** "main" (default) or "small" / "fast" (the small model, only with the operator's routing flag on). */
  tier?: string;
  /**
   * The academy (`ten_…`) whose data the call carries, set by the calling service from its own
   * server-side record (a ticket's academy, the academy an operator opened), never from a client.
   * Required for `ACADEMY_DATA_CAPABILITIES`; absent for a call about no academy.
   */
  tenantId?: string;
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
      const geo = await inferenceGeo();
      // Data residency for a call about one academy: refused before any spend, limit or send.
      if (typeof req.tenantId === "string")
        await assertTenantResidency(req.tenantId, routeOf(provider, null, geo));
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
