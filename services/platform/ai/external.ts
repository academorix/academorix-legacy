import { newPublicId, withTenant } from "@academorix/db";
import { api, APIError } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import {
  AI_CAP_REACHED,
  AI_OFF,
  AI_PLATFORM_OFF,
  creditSource,
  currentPlan,
  monthUsed,
  platformAiOn,
  topUpRemaining,
} from "./api";
import { creditsOf } from "./credits";
import { AiExternalUsageRow, AiSettingsRow } from "./entities";
import { getOrm } from "./orm";
import { gpuCostMicros } from "./prices";

/*
 * ai.meterExternal (video analysis, slice 10; ADR 0041 rule 7, ADR 0038): meter work that is not a
 * model call into the academy's AI credits — today the GPU seconds of one video analysis job.
 * Internal only, called by the owning service as the person who started the work. One row per
 * job (`refId`): a retried result returns the first row and is never charged twice.
 *
 * Credits come from cost like a question's (credits.ts `creditsOf`: cost ÷ 10,000 micro-US$,
 * rounded, at least 1 once any GPU second ran). GPU work needs a GPU price in the table in force
 * (prices.ts): without one it is refused, so nothing GPU-metered runs unpriced. Its credits are
 * not questions, but they count toward the academy's monthly credits (`monthUsed`): the cap and
 * the plan allowance hold for GPU work and model calls alike.
 *
 * ai.admitExternal is asked BEFORE any GPU job starts (a match analysis, a skills attempt): the
 * platform kill switch (`ai.engine`), the academy's AI switch, then the month's credits against the
 * academy's own cap, the plan allowance and purchased top-ups (video DPIA section 7: "when the
 * month's budget is used, new jobs wait for the next month or an owner top-up").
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
      if (!(EXTERNAL_CAPABILITIES as readonly string[]).includes(req.capability))
        throw APIError.invalidArgument("unknown metered capability");
      // Fails closed: an unreadable flag stops the job like an off one.
      if (!(await platformAiOn())) throw APIError.failedPrecondition(AI_PLATFORM_OFF);
      const { settings, used } = await withTenant(await getOrm(), a, async (em) => ({
        settings: await em.findOne(AiSettingsRow, {}),
        used: await monthUsed(em),
      }));
      if (!settings?.enabled) throw APIError.failedPrecondition(AI_OFF);
      const source = creditSource(await currentPlan(), settings.monthlyCap ?? null, used);
      if (source === "stop" || (source === "top_up" && (await topUpRemaining()) <= 0))
        throw APIError.resourceExhausted(AI_CAP_REACHED);
      return { ok: true, fromTopUp: source === "top_up" };
    }),
);

/** Capabilities that may be metered here (a closed list). */
export const EXTERNAL_CAPABILITIES = ["video.analysis"] as const;
/** The local fake runner's GPU seconds are metered like real ones, under their own provider. */
export const EXTERNAL_PROVIDERS = ["gpu-fake", "gpu-batch"] as const;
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
        throw APIError.invalidArgument("unknown metered capability");
      if (!(EXTERNAL_PROVIDERS as readonly string[]).includes(req.provider))
        throw APIError.invalidArgument("unknown metered provider");
      const refId = (req.refId ?? "").trim();
      if (!refId || refId.length > 64) throw APIError.invalidArgument("refId is required");
      if (
        !Number.isInteger(req.gpuSeconds) ||
        req.gpuSeconds < 0 ||
        req.gpuSeconds > MAX_GPU_SECONDS
      )
        throw APIError.invalidArgument("gpuSeconds must be a whole number from 0 to 86400");
      const at = new Date();
      const price = gpuCostMicros(req.gpuSeconds, at);
      if (!price.priced) throw APIError.failedPrecondition(GPU_NOT_PRICED);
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
