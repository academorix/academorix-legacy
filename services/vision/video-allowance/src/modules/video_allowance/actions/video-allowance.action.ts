import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { getOrm } from "../../../database/orm";
import { videoAllowanceCarved } from "../functions/carve-flag.function";
import { ensureCopied } from "../functions/copy.function";
import {
  balanceOf,
  countOf,
  grantPack,
  refOf,
  refundPacks,
  spendPacks,
} from "../functions/video-allowance.function";

/*
 * The Video Analytics packs (owner decision 2026-11-12, AI-OWNER-DECISIONS item 7), carved out of
 * platform/tenancy (ACA-2796). Internal only; the tenant comes from AuthData, never the request.
 *
 *   POST /internal/video-allowance/balance  (ai, tenancy billing) videos left, unexpired
 *   POST /internal/video-allowance/spend    (ai) spend videos for one job, oldest-expiring first
 *   POST /internal/video-allowance/refund   (ai) give a failed / cancelled job's videos back
 *   POST /internal/video-allowance/grant    (tenancy billing) record one paid pack, once per
 *                                           Checkout Session (`sourceRef`)
 *
 * Their one-release aliases are tenancy's `/internal/tenancy/video-top-up/*` (deprecation log).
 * With `carve.video_allowance.enabled` off (the default everywhere) each answers
 * `failed_precondition` and writes nothing: tenancy still owns the packs.
 */

export const CARVE_OFF = "the video allowance still runs in tenancy";

async function carvedCaller() {
  const a = tenantCaller();
  if (!(await videoAllowanceCarved()))
    throw coded.failedPrecondition("video_allowance_carve_off", CARVE_OFF);
  await ensureCopied(a);
  return a;
}

export interface VideoAllowanceBalance {
  /** Purchased videos not yet spent and not expired. */
  remaining: number;
  /** When the next unspent videos expire; null with none left. */
  nextExpiresAt: string | null;
}

/** Internal (ai, tenancy billing): purchased videos left for the caller's academy. */
export const videoAllowanceBalance = api(
  { expose: false, auth: true, method: "POST", path: "/internal/video-allowance/balance" },
  async (): Promise<VideoAllowanceBalance> =>
    guard(async () => {
      const a = await carvedCaller();
      return withTenant(await getOrm(), a, (em) => balanceOf(em));
    }),
);

export interface SpendVideoAllowanceRequest {
  /** The video job paying (1–64 letters, digits, `_` or `-`). */
  refId: string;
  /** Videos to spend, 1–100. */
  count: number;
}

/**
 * Internal (ai): spend `count` purchased videos for one video job, from the packs that expire
 * first. Idempotent per job. `spent` < `count` when a race used the last ones.
 */
export const spendVideoAllowance = api(
  { expose: false, auth: true, method: "POST", path: "/internal/video-allowance/spend" },
  async (req: SpendVideoAllowanceRequest): Promise<{ spent: number }> =>
    guard(async () => {
      const refId = refOf(req.refId);
      const count = countOf(req.count);
      const a = await carvedCaller();
      const spent = await withTenant(await getOrm(), a, (em) => spendPacks(em, refId, count));
      return { spent };
    }),
);

/** Internal (ai): give back the videos one job spent, to the packs that paid them, once. */
export const refundVideoAllowance = api(
  { expose: false, auth: true, method: "POST", path: "/internal/video-allowance/refund" },
  async (req: { refId: string }): Promise<{ refunded: number }> =>
    guard(async () => {
      const refId = refOf(req.refId);
      const a = await carvedCaller();
      const refunded = await withTenant(await getOrm(), a, (em) => refundPacks(em, refId));
      return { refunded };
    }),
);

export interface GrantVideoAllowanceRequest {
  /** A current pack id, or a retired one a late webhook still grants. */
  pack: string;
  /** The paid Checkout Session (cs_…): a pack is granted once per session. */
  sourceRef: string;
  /** What was paid, integer minor units of `currency`. */
  amountMinor: number;
  currency: string;
  /** Who started the checkout (usr_…); null when unknown. */
  purchasedBy: string | null;
}

/**
 * Internal (tenancy billing): record one paid pack for the caller's academy (the buyer, or the
 * academy the signed Stripe webhook named, as tenancy's synthetic AuthData). `granted` false for
 * an unknown pack or a session already granted.
 */
export const grantVideoAllowance = api(
  { expose: false, auth: true, method: "POST", path: "/internal/video-allowance/grant" },
  async (req: GrantVideoAllowanceRequest): Promise<{ granted: boolean }> =>
    guard(async () => {
      const a = await carvedCaller();
      const sourceRef = typeof req.sourceRef === "string" ? req.sourceRef.trim() : "";
      if (!sourceRef || sourceRef.length > 255)
        throw coded.invalidArgument("video_allowance_invalid_source_ref", "sourceRef is required");
      const granted = await withTenant(await getOrm(), a, (em) =>
        grantPack(em, {
          pack: req.pack,
          sourceRef,
          amountMinor: req.amountMinor,
          currency: req.currency,
          purchasedBy: req.purchasedBy,
        }),
      );
      return { granted };
    }),
);
