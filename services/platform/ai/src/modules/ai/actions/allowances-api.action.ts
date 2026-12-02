import { withTenant } from "@academorix/db";
import { aiCreditMonth, aiCreditResetsAt, VIDEO_MINUTES_PER_UNIT } from "@academorix/domain";
import { api } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import {
  academyRemaining,
  canSeeAcademy,
  limitsOf,
} from "../../credits/actions/credits-api.action";
import { creditsThisMonth } from "../listeners/ledger.listener";
import { getOrm } from "../../../database/orm";
import { videoAllowanceOn, videoMonth } from "./video-allowance.action";

/*
 * `GET /ai/allowances` — Settings → AI's two meters (owner decision 2026-11-12): "Sidekick"
 * (token-priced credits) and "Video Analytics" (videos), each with used / allowance / packs and
 * what is left. Owners and admins who can edit academy settings or billing (the same people the
 * 80% / 100% alerts go to). Every figure is the server's ledger; nothing is written.
 *
 * A pool whose switch is off answers null (`ai.credits.tokenPriced` for Sidekick,
 * `ai.video.allowance` for Video Analytics), so the page shows nothing new until it is on. The
 * packs on sale come from `GET /tenancy/billing` (`aiTopUps`, `videoTopUps`).
 */

export interface SidekickMeterWire {
  /** Credits used this month. */
  used: number;
  /** The plan's credits a month (after any contract figure); null = no plan limit. */
  allowance: number | null;
  /** The academy's own monthly cap (null = none). */
  academyCap: number | null;
  /** Purchased credits left. */
  packsLeft: number;
  /** Plan left + packs, never above the academy cap's room (null = no limit). */
  remaining: number | null;
}

export interface VideoMeterWire {
  /** Videos counted this month (reserved or finished). */
  used: number;
  /** Of `used`, videos of jobs still running. */
  reserved: number;
  /** The plan's videos a month (after any contract figure). */
  allowance: number;
  /** The academy's own cap (`billing.credits.video.academyCap`; null = none). */
  academyCap: number | null;
  /** Purchased videos left. */
  packsLeft: number;
  /** Plan left + packs, never above the academy cap's room. */
  remaining: number;
  /** Footage minutes one video covers (longer footage counts as more). */
  minutesPerVideo: number;
}

export interface AiAllowancesWire {
  /** YYYY-MM (UTC). */
  month: string;
  /** When both allowances reset (00:00 UTC on the 1st); nothing rolls over. */
  resetsAt: string;
  /** Null while `ai.credits.tokenPriced` is off. */
  sidekick: SidekickMeterWire | null;
  /** Null while `ai.video.allowance` is off. */
  video: VideoMeterWire | null;
}

/** What is left of the video pool: plan left + packs, never above the academy cap's room. */
export function videoRemaining(v: {
  used: number;
  planUsed?: number;
  allowance: number;
  academyCap: number | null;
  packsLeft: number;
}): number {
  const planUsed = v.planUsed ?? v.used;
  const fromPlan = Math.max(0, v.allowance - planUsed) + Math.max(0, v.packsLeft);
  return v.academyCap === null ? fromPlan : Math.min(fromPlan, Math.max(0, v.academyCap - v.used));
}

/** Both meters of the session's academy, read for whoever the endpoint has already let in. */
async function allowancesOf(a: ReturnType<typeof tenantCaller>): Promise<AiAllowancesWire> {
  const l = await limitsOf(a);
  let sidekick: SidekickMeterWire | null = null;
  if (l.tokenPriced) {
    const used = (await withTenant(await getOrm(), a, (em) => creditsThisMonth(em, null))).academy;
    sidekick = {
      used,
      allowance: l.allowance,
      academyCap: l.academyCap,
      packsLeft: l.topUpsLeft,
      remaining: academyRemaining(used, l),
    };
  }
  let video: VideoMeterWire | null = null;
  if (await videoAllowanceOn()) {
    const v = await videoMonth(a);
    video = {
      used: v.used,
      reserved: v.reserved,
      allowance: v.allowance,
      academyCap: v.academyCap,
      packsLeft: v.packsLeft,
      remaining: videoRemaining(v),
      minutesPerVideo: VIDEO_MINUTES_PER_UNIT,
    };
  }
  return {
    month: aiCreditMonth(),
    resetsAt: aiCreditResetsAt().toISOString(),
    sidekick,
    video,
  };
}

export const aiAllowances = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/ai/allowances" },
  async (): Promise<AiAllowancesWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!canSeeAcademy(a))
        throw coded.permissionDenied(
          "ai_missing_permission_settings_tenant_edit",
          "missing permission settings.tenant.edit",
        );
      return allowancesOf(a);
    }),
);

/**
 * `POST /internal/ai/allowances` — the same two meters for another service that has already
 * decided who may see them: tenancy's usage ledger (R1-73, ACA-840) answers billing managers
 * (`settings.billing.manage`) only. The tenant is the session's; nothing is written.
 */
export const academyAllowancesInternal = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/allowances" },
  async (): Promise<AiAllowancesWire> => guard(async () => allowancesOf(tenantCaller())),
);
