import { newPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import {
  AI_CAP_REACHED,
  AI_OFF,
  AI_PLATFORM_OFF,
  creditSource,
  legacyOf,
  currentPlan,
  monthUsed,
  platformAiOn,
  topUpRemaining,
} from "./api";
import { creditsOf } from "../../credits/functions/credits";
import { AiExternalUsageRow, AiSettingsRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { aiConfig, aiRuns } from "./settings-read";
import { gpuCostMicros } from "../functions/prices";

/*
 * GPU work outside a model call (video analysis, slice 10; ADR 0041 rule 7, ADR 0038).
 *
 * ai.admitExternal is asked BEFORE any GPU job starts: the platform kill switch (`ai.engine`, read
 * from the store, fails closed) and the academy's AI switch with the current AI notice accepted.
 * Then the budget, which depends on how the work is paid for:
 *
 *   video.analysis   a match analysis job: paid in Video Analytics videos (the allowances pool,
 *                    `ai.reserveVideo` / `ai.settleVideo` / `ai.releaseVideo`, video-allowance.ts),
 *                    reserved by the video service right after this admit. Its GPU seconds are not
 *                    turned into Sidekick credits; meterExternal refuses this capability.
 *   video.highlights, video.trialDay, video.skills
 *                    the clip step, trial-day analysis and skills attempts, still metered into the
 *                    academy's AI credits (an owner item: the pool has no unit for them yet). The
 *                    admit checks the month's credits against the academy's own cap, the plan
 *                    allowance and purchased top-ups (video DPIA section 7), and their credits count
 *                    toward the monthly credits (`monthUsed`).
 *
 * ai.meterExternal: internal only, called by the owning service as the person who started the
 * work. One row per job (`refId`): a retried result returns the first row and is never charged
 * twice. Credits come from cost like a question's (credits.ts `creditsOf`: cost ÷ 10,000
 * micro-US$, rounded, at least 1 once any GPU second ran). GPU work needs a GPU price in the table
 * in force (prices.ts): without one it is refused, so nothing GPU-metered runs unpriced.
 */

export interface ExternalAdmitWire {
  ok: boolean;
  /** Past the plan allowance: the job is paid from purchased credits. */
  fromTopUp: boolean;
}

export const admitExternal = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/admit-external" },
  async (req: { capability: string }): Promise<ExternalAdmitWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(ADMIT_CAPABILITIES as readonly string[]).includes(req.capability))
        throw coded.invalidArgument("ai_unknown_metered_capability", "unknown metered capability");
      // Fails closed: an unreadable flag stops the job like an off one.
      if (!(await platformAiOn()))
        throw coded.failedPrecondition("ai_platform_off", AI_PLATFORM_OFF);
      const { legacy, used } = await withTenant(await getOrm(), a, async (em) => ({
        legacy: legacyOf(await em.findOne(AiSettingsRow, {})),
        used: await monthUsed(em),
      }));
      // The academy's switch with the current AI notice accepted (as every model call).
      const cfg = await aiConfig(a.tenantID, legacy);
      if (!aiRuns(cfg)) throw coded.failedPrecondition("ai_off", AI_OFF);
      // A match analysis is paid in videos: its reservation (ai.reserveVideo) is the budget check.
      if (POOL_CAPABILITIES.includes(req.capability)) return { ok: true, fromTopUp: false };
      const source = creditSource(await currentPlan(), cfg.monthlyCap, used);
      if (source === "stop" || (source === "top_up" && (await topUpRemaining()) <= 0))
        throw coded.resourceExhausted("ai_cap_reached", AI_CAP_REACHED);
      return { ok: true, fromTopUp: source === "top_up" };
    }),
);

/** GPU work paid from the Video Analytics allowance (videos), never metered into credits. */
export const POOL_CAPABILITIES: readonly string[] = ["video.analysis"];
/** Capabilities that may be metered into credits here (a closed list). */
export const EXTERNAL_CAPABILITIES = [
  // Skills challenges (video.skillsChallenges): one attempt's scoring, ref = the attempt id.
  "video.skills",
  // Player highlight reels (video.highlights): the clip step's GPU seconds, ref = the cut's id.
  "video.highlights",
  // Trial-day assessment (video.trialDay): the trial session's analysis (ref = the session id)
  // and the clip step (ref = the first assessment's id).
  "video.trialDay",
] as const;
/**
 * The local fake runner's GPU seconds are metered like real ones, under their own provider;
 * "gpu-local" is the real worker on a developer machine (runner "rfdetr", w2).
 */
export const EXTERNAL_PROVIDERS = ["gpu-fake", "gpu-local", "gpu-batch"] as const;
/** What ai.admitExternal accepts: the pool-paid work and the credit-metered work. */
export const ADMIT_CAPABILITIES: readonly string[] = [
  ...POOL_CAPABILITIES,
  ...EXTERNAL_CAPABILITIES,
];
export const GPU_NOT_PRICED = "GPU work is not priced yet: it can't run until a GPU price is set";
const MAX_GPU_SECONDS = 24 * 3600;

export interface ExternalUsageWire {
  id: string;
  capability: string;
  gpuSeconds: number;
  costMicros: number;
  credits: number;
  priceVersion: string;
  /** False when this ref was already metered (a retry): nothing new was charged. */
  charged: boolean;
}

/** Credits for a GPU cost: cost ÷ 10,000 micro-US$, rounded, at least 1 once a second ran. */
export const gpuCredits = (gpuSeconds: number, costMicros: number): number =>
  gpuSeconds > 0 ? Math.max(1, creditsOf(costMicros)) : 0;

export const meterExternal = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/ai/meter-external",
    tags: ["writes-as-caller"],
  },
  async (req: {
    capability: string;
    provider: string;
    refId: string;
    gpuSeconds: number;
  }): Promise<ExternalUsageWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(EXTERNAL_CAPABILITIES as readonly string[]).includes(req.capability))
        throw coded.invalidArgument("ai_unknown_metered_capability", "unknown metered capability");
      if (!(EXTERNAL_PROVIDERS as readonly string[]).includes(req.provider))
        throw coded.invalidArgument("ai_unknown_metered_provider", "unknown metered provider");
      const refId = (req.refId ?? "").trim();
      if (!refId || refId.length > 64)
        throw coded.invalidArgument("ai_refid_is_required", "refId is required");
      if (
        !Number.isInteger(req.gpuSeconds) ||
        req.gpuSeconds < 0 ||
        req.gpuSeconds > MAX_GPU_SECONDS
      )
        throw coded.invalidArgument(
          "ai_gpuseconds_must_be_whole_number_from_0",
          "gpuSeconds must be a whole number from 0 to 86400",
        );
      const at = new Date();
      const price = gpuCostMicros(req.gpuSeconds, at);
      if (!price.priced) throw coded.failedPrecondition("ai_gpu_not_priced", GPU_NOT_PRICED);
      return withTenant(await getOrm(), a, async (em) => {
        const prior = await em.findOne(AiExternalUsageRow, {
          capability: req.capability,
          refId,
        });
        if (prior)
          return {
            id: prior.id,
            capability: prior.capability,
            gpuSeconds: prior.gpuSeconds,
            costMicros: prior.costMicros,
            credits: prior.credits,
            priceVersion: prior.priceVersion,
            charged: false,
          };
        const row = em.create(AiExternalUsageRow, {
          id: newPublicId("aiExternalUsage"),
          tenantId: a.tenantID,
          capability: req.capability,
          provider: req.provider,
          refId,
          gpuSeconds: req.gpuSeconds,
          costMicros: price.costMicros,
          credits: gpuCredits(req.gpuSeconds, price.costMicros),
          priceVersion: price.priceVersion,
          createdAt: at,
        });
        await em.flush();
        return {
          id: row.id,
          capability: row.capability,
          gpuSeconds: row.gpuSeconds,
          costMicros: row.costMicros,
          credits: row.credits,
          priceVersion: row.priceVersion,
          charged: true,
        };
      });
    }),
);
