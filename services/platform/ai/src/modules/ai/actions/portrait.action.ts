import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import {
  PORTRAIT_CAPABILITY,
  PORTRAIT_COST_MAX_MICROS,
  isAllowedPortraitProvider,
} from "@academorix/domain";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import {
  AI_CAP_REACHED,
  AI_OFF,
  AI_PLATFORM_OFF,
  creditSource,
  currentPlan,
  legacyOf,
  monthUsed,
  platformAiOn,
  topUpRemaining,
} from "./api.action";
import { recordAudit } from "../functions/audit-publish.function";
import { creditsOf, paidFrom } from "../../credits/functions/credits.function";
import { AiSettingsRow, AiUsageRow } from "../../../database/entities/entities";
import {
  academyMemberCap,
  capabilityOff,
  creditsThisMonth,
  holdCredit,
  lockPeriod,
  maybeAlert,
  releaseHold,
  sidekickAllowance,
  tokenPricedOn,
} from "../listeners/ledger.listener";
import { getOrm } from "../../../database/orm";
import { aiConfig, aiRuns } from "./settings-read.action";

/*
 * Media day portraits on the shared AI credit ledger (owner decision MD-8, ADR 0038). A portrait
 * has no pool of its own: a SUCCEEDED portrait is charged at the provider's real cost in AI credits
 * (1 credit = US$0.01, credits.ts `creditsOf`, at least 1), as one `ai_usage` row tagged
 * `mediaday.portrait`, so the plan's monthly credits, the academy's own cap, each member's cap, the
 * top-ups and the 80% / 100% alerts all apply to it exactly as to a question. A failed attempt is
 * never charged (the service writes no row for it and gives its hold back).
 *
 * The three endpoints are internal and called by `services/academorix/coaching/media-day` as the person who
 * asked for the portrait (the worker builds that AuthData from the job's `requestedBy`):
 *
 *   ai.admitPortrait    BEFORE the provider is called (and, with `checkOnly`, when a portrait is
 *                       requested): the platform kill switch, the operator's `mediaday` capability
 *                       switch, the academy's AI switch with the current notice, then the same
 *                       credit gate as a question (member cap, academy cap, plan, top-ups). With
 *                       token pricing on it takes a 1-credit hold for the job; off, the legacy
 *                       one-credit-per-question count is the gate and no hold is taken.
 *   ai.meterPortrait    once the portrait was stored and the job settled `succeeded`: one row, one
 *                       per job (`refId`, a retry returns the first row and is never charged twice).
 *   ai.releasePortrait  an attempt that failed or was cancelled: gives the hold back.
 *
 * Counts and integer micro-US$ only: no photo, no name, no provider text. The row names the
 * requester like every ai_usage row (erased with the member by `member-erasure.ts`).
 */

/** The provider-reported price carries no table version: the row says so. */
export const PORTRAIT_PRICE_VERSION = "provider-reported";

export interface PortraitAdmitWire {
  ok: boolean;
  /** The 1-credit hold taken for the job (token pricing on, not `checkOnly`); else null. */
  holdId: string | null;
  /** Past the plan allowance: the portrait is paid from purchased credits. */
  fromTopUp: boolean;
}

export interface PortraitMeterWire {
  id: string;
  costMicros: number;
  credits: number;
  /** False when this job was already metered (a retry): nothing new was charged. */
  charged: boolean;
}

/** The job's id (`mdp_…`) as the uuid the ledger keys it by (`ai_usage.turn_id`). */
function jobUuid(refId: unknown): string {
  try {
    if (typeof refId !== "string") throw new Error("not a string");
    return fromPublicId("mediadayPortrait", refId);
  } catch {
    throw coded.invalidArgument("ai_refid_is_required", "refId must be a portrait job id");
  }
}

async function admitChecks(a: AuthData & { tenantID: string }) {
  // Fails closed: an unreadable switch stops the portrait like an off one.
  if (!(await platformAiOn())) throw coded.failedPrecondition("ai_platform_off", AI_PLATFORM_OFF);
  if (await capabilityOff(PORTRAIT_CAPABILITY))
    throw coded.failedPrecondition("ai_platform_off", AI_PLATFORM_OFF);
  const legacy = await withTenant(await getOrm(), a, async (em) =>
    legacyOf(await em.findOne(AiSettingsRow, {})),
  );
  const cfg = await aiConfig(a.tenantID, legacy);
  // The academy's switch with the current AI notice accepted (as every model call).
  if (!aiRuns(cfg)) throw coded.failedPrecondition("ai_off", AI_OFF);
  return cfg;
}

export const admitPortrait = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/admit-portrait" },
  async (req: { refId: string; checkOnly?: boolean }): Promise<PortraitAdmitWire> =>
    guard(async () => {
      const a = tenantCaller();
      const turnId = jobUuid(req.refId);
      const cfg = await admitChecks(a);
      if (await tokenPricedOn()) {
        const hold = await holdCredit(
          a,
          {
            academyCap: cfg.monthlyCap,
            allowance: await sidekickAllowance(),
            topUpsLeft: await topUpRemaining(true),
            academyMemberCap: await academyMemberCap(a.tenantID),
            turnId,
          },
          req.checkOnly === true,
        );
        return { ok: true, holdId: hold.id === "" ? null : hold.id, fromTopUp: hold.fromTopUp };
      }
      // Legacy count (token pricing off): the portrait is one "answer" against the cap.
      const used = await withTenant(await getOrm(), a, (em) => monthUsed(em));
      const source = creditSource(await currentPlan(), cfg.monthlyCap, used);
      if (source === "stop" || (source === "top_up" && (await topUpRemaining()) <= 0))
        throw coded.resourceExhausted("ai_cap_reached", AI_CAP_REACHED);
      return { ok: true, holdId: null, fromTopUp: source === "top_up" };
    }),
);

export const releasePortrait = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/ai/release-portrait",
    tags: ["writes-as-caller"],
  },
  async (req: { refId: string; holdId?: string }): Promise<{ released: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      const turnId = jobUuid(req.refId);
      await withTenant(await getOrm(), a, (em) =>
        releaseHold(em, { holdId: req.holdId ?? null, turnId }),
      );
      return { released: true };
    }),
);

export const meterPortrait = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/ai/meter-portrait",
    tags: ["writes-as-caller"],
  },
  async (req: {
    refId: string;
    provider: string;
    costMicros: number;
    holdId?: string;
  }): Promise<PortraitMeterWire> =>
    guard(async () => {
      const a = tenantCaller();
      const turnId = jobUuid(req.refId);
      if (!isAllowedPortraitProvider(req.provider))
        throw coded.invalidArgument("ai_unknown_metered_provider", "unknown metered provider");
      if (
        !Number.isInteger(req.costMicros) ||
        req.costMicros < 0 ||
        req.costMicros > PORTRAIT_COST_MAX_MICROS
      )
        throw coded.invalidArgument(
          "ai_cost_must_be_whole_micro_dollars",
          "costMicros must be a whole number of micro-US$ from 0 to 10000000",
        );
      const priced = await tokenPricedOn();
      // Read before the transaction (as meter does): the plan's allowance and the legacy source.
      const allowance = priced ? await sidekickAllowance() : null;
      const credits = Math.max(1, creditsOf(req.costMicros));
      let fromTopUp = 0;
      let legacyTopUp = false;
      const out = await withTenant(await getOrm(), a, async (em) => {
        const prior = await em.findOne(AiUsageRow, {
          turnId,
          capability: PORTRAIT_CAPABILITY,
          outcome: "ok",
        });
        if (prior) {
          await releaseHold(em, { holdId: req.holdId ?? null, turnId });
          return {
            id: prior.id,
            costMicros: Number(prior.costMicros),
            credits: prior.credits,
            charged: false,
          };
        }
        let source: "plan" | "top_up" = "plan";
        if (priced) {
          if (allowance != null) {
            await lockPeriod(em, a.tenantID);
            const { academy } = await creditsThisMonth(em, null);
            const p = paidFrom(academy, credits, allowance);
            source = p.source;
            fromTopUp = p.fromTopUp;
          }
          await releaseHold(em, { holdId: req.holdId ?? null, turnId });
        } else {
          const used = await monthUsed(em);
          legacyTopUp = creditSource(await currentPlan(), null, used) === "top_up";
          source = legacyTopUp ? "top_up" : "plan";
        }
        await em.execute(
          "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
          [fromPublicId("tenant", a.tenantID)],
        );
        const id = newPublicId("aiCall");
        em.create(AiUsageRow, {
          id,
          tenantId: a.tenantID,
          userId: a.userID,
          capability: PORTRAIT_CAPABILITY,
          provider: req.provider,
          model: "portrait",
          inputTokens: 0,
          outputTokens: 0,
          redactions: 0,
          contextRecords: 0,
          outcome: "ok",
          createdAt: new Date(),
          // One question of one step: the job. Its uuid is the idempotency key (looked up above).
          turnId,
          step: 1,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          serverToolUses: 0,
          costMicros: req.costMicros,
          credits,
          priceVersion: PORTRAIT_PRICE_VERSION,
          conversationId: null,
          source,
          region: null,
        });
        await em.flush();
        return { id, costMicros: req.costMicros, credits, charged: true };
      });
      if (out.charged) {
        if (priced) {
          // The part past the plan allowance comes out of top-ups, oldest-expiring first.
          if (fromTopUp > 0) {
            const spent = await tenancy
              .consumeAiTopUp({ count: fromTopUp, tokenPriced: true })
              .catch(() => ({ consumed: false }));
            if (!spent.consumed) warn("ai top-up credits not spent", { capability: "mediaday" });
          }
          const cfg = await aiConfig(a.tenantID, null);
          await maybeAlert(a, { academyCap: cfg.monthlyCap, allowance });
        } else if (legacyTopUp) {
          const spent = await tenancy.consumeAiTopUp({}).catch(() => ({ consumed: false }));
          if (!spent.consumed) warn("ai top-up credit not spent", { capability: "mediaday" });
        }
        await recordAudit(a, a.tenantID, {
          action: "ai.generated",
          scopePath: a.grantedPaths[0]?.split(".")[0] ?? "academy",
          target: { type: "ai_call", id: out.id, label: PORTRAIT_CAPABILITY },
          changes: [
            { field: "capability", after: PORTRAIT_CAPABILITY, class: "internal" },
            { field: "outcome", after: "ok", class: "internal" },
            { field: "costMicros", after: out.costMicros, class: "internal" },
            { field: "credits", after: out.credits, class: "internal" },
          ],
        });
      }
      return out;
    }),
);
