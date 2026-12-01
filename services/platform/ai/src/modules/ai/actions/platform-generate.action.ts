import { api } from "encore.dev/api";
import { randomUUID } from "node:crypto";

import { guard, coded } from "#lib/errors";
import { hit } from "#lib/rate-limit";
import {
  AI_PLATFORM_OFF,
  inferenceGeo,
  logFailure,
  pickPlatformBedrock,
  platformAiOn,
  platformBedrockAllowed,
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
  PLATFORM_PEOPLE_TEXT,
  PLATFORM_PEOPLE_TEXT_REFUSED,
  platformAthleteDataRefusal,
  platformProviderFor,
  platformRedacted,
  platformRefusal,
  type PlatformBucket,
} from "../functions/platform-rule.function";
import { costMicros, meteredTokens } from "../functions/prices.function";
import { redactPii } from "../functions/redact.function";
import { routeOf } from "../functions/bedrock-route-gate.function";
import { assertTenantResidency } from "../functions/residency-gate";
import { tierOf } from "../functions/routing.function";

/*
 * `ai.generatePlatform` (internal): one model call for no academy — the operator's assist and the
 * public help chat (platform-rule.ts). The same engine guarantees as every call: the platform kill
 * switch (`ai.engine`) and the operator's per-capability switch first, the Claude API (support
 * text: Bedrock first, see below), inference geography from the operator flag, PII redaction of
 * everything sent, no
 * tools, the platform's monthly spend ceiling and (public bucket) the daily cap (budget.ts). The
 * caller checks its own feature flag (`ai.operator.assist`, `ai.publicHelp`) and who
 * may ask before calling. Metered in `ai_platform_usage` (counts only), never in an academy's
 * credits.
 *
 * ACA-2892 fix round: this call is outside the provider decision (`resolveProvider`) and always
 * runs on the Claude API, so it never carries athlete data. A capability not declared free of it,
 * or a text holding an athlete or person record id, is refused with `ai_platform_athlete_data`
 * (platform-rule.ts `platformAthleteDataRefusal`) before any credit, rate limit or provider call.
 *
 * ACA-2896 (HIGH, flag `support.ai.redaction`): support text (`PLATFORM_PEOPLE_TEXT`: a ticket's
 * thread, an operator's question) runs on Amazon Bedrock while Bedrock is allowed; with Bedrock
 * off it runs on the Claude API only when the caller removed people's details (`redacted`, checked
 * by `platformRedacted`), else it is refused with `ai_platform_people_text_needs_bedrock` before
 * anything is spent or sent.
 *
 * A call about one academy's data names it (`tenantId`; platform-rule.ts
 * `ACADEMY_DATA_CAPABILITIES` must): its data region is checked like every academy call
 * (ACA-2747 D3, residency-gate.ts `assertTenantResidency`) against the route that will run
 * (Bedrock's Region, or the Claude API's inference location) before anything is spent or sent.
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
   * ACA-2896: the caller replaced people's names, e-mails, phones and person ids with placeholders
   * (@academorix/domain `peopleRedactor`). Lets support text run on the Claude API while Bedrock
   * is off; checked again here for what has a provable shape (`platformRedacted`).
   */
  redacted?: boolean;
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
      // Never athlete data on a platform call, whichever provider runs it (fails closed).
      const athlete = platformAthleteDataRefusal(req);
      if (athlete) throw coded.failedPrecondition("ai_platform_athlete_data", athlete);
      const bucket = req.bucket as PlatformBucket;
      if (!(await platformAiOn()))
        throw coded.failedPrecondition("ai_platform_off", AI_PLATFORM_OFF);
      if (await capabilityOff(req.capability))
        throw coded.failedPrecondition("ai_platform_off", AI_PLATFORM_OFF);
      // ACA-2896: support text runs on Bedrock, or on the Claude API only when redacted.
      const provider = platformProviderFor({
        capability: req.capability,
        bedrockAllowed: PLATFORM_PEOPLE_TEXT.includes(req.capability)
          ? await platformBedrockAllowed()
          : false,
        redacted: platformRedacted(req),
      });
      if (provider === null)
        throw coded.failedPrecondition(
          "ai_platform_people_text_needs_bedrock",
          PLATFORM_PEOPLE_TEXT_REFUSED,
        );
      const bedrock =
        provider === "bedrock" ? await pickPlatformBedrock(tierOf(req.tier), req.capability) : null;
      const geo: Awaited<ReturnType<typeof inferenceGeo>> = bedrock
        ? bedrock.inferenceGeo
        : await inferenceGeo();
      // Data residency for a call about one academy (ACA-2747 D3), on the route that will run:
      // refused before any spend, limit or send.
      const route = bedrock
        ? routeOf("bedrock", bedrock.region, geo)
        : routeOf(DEFAULT_PROVIDER, null, geo);
      if (typeof req.tenantId === "string") await assertTenantResidency(req.tenantId, route);
      if (!bedrock && !providerConfigured(DEFAULT_PROVIDER))
        throw coded.failedPrecondition(
          "ai_provider_not_configured",
          `AI provider ${DEFAULT_PROVIDER} is not configured: set the ${PROVIDER_SECRET[DEFAULT_PROVIDER]} secret`,
        );
      // The platform's monthly spend ceiling, and the public chat's own daily cap (budget.ts).
      await assertMonthlyBudget();
      if (bucket === "public") await assertPublicDailyCap();
      await hit(
        callCounter,
        { bucket: `ai-platform-${bucket}`, max: PLATFORM_HOURLY[bucket], windowMs: 3_600_000 },
        bucket,
      );
      let engine: ReturnType<typeof engineFor>;
      if (bedrock) {
        engine = engineFor("bedrock", bedrock.model, geo, bedrock.region ?? undefined);
      } else {
        const { model } = await routedModel(DEFAULT_PROVIDER, tierOf(req.tier), req.capability);
        engine = engineFor(DEFAULT_PROVIDER, model, geo);
      }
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
